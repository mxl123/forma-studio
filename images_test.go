package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Run the packaged maintenance command against an isolated, real v3 store
// with an active WAL. No inherited production credentials or paths.
func TestImageAdminBackupAndPrune(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("维护测试")
	path := owner.project("保留历史图片")
	dir := t.TempDir()
	tool := filepath.Join(dir, "forma-admin")
	if out, err := exec.CommandContext(t.Context(), "go", "build", "-o", tool, "./cmd/forma-admin").CombinedOutput(); err != nil {
		t.Fatalf("build admin: %v %s", err, out)
	}
	admin := func(input []byte, args ...string) ([]byte, error) {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), tool, args...)
		cmd.Dir = dir
		cmd.Env = []string{"FORMA_DB=" + f.dbPath}
		cmd.Stdin = bytes.NewReader(input)
		return cmd.CombinedOutput()
	}
	must := func(input []byte, args ...string) []byte {
		t.Helper()
		out, err := admin(input, args...)
		if err != nil {
			t.Fatalf("admin %s: %v %.250s", args, err, out)
		}
		return out
	}
	execute := func(query string, args ...any) {
		t.Helper()
		if _, err := f.s.db.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	picture := func(shade uint8) string {
		t.Helper()
		return owner.read("POST", path+"/assets", obj{"data": imageURI(t, "image/png", shade)})["src"].(string)
	}
	historical, canvas, edits, live := picture(1), picture(2), picture(3), picture(4)
	malformed, renewed, late, unused, unused2 := picture(5), picture(6), picture(7), picture(8), picture(9)
	execute("UPDATE images SET created='2001-01-01T00:00:00.000Z'")
	execute("UPDATE images SET created='0000-invalid' WHERE id=?", filepath.Base(malformed))
	if renewed != picture(6) {
		t.Fatal("lost staged image on re-upload")
	}
	recent := picture(10)
	// Only the older approved snapshot still refers to this image.
	change := apiChange(1)
	change["document"] = "# 产品"
	change["design"] = imageDesign(historical)
	owner.expect("PUT", path, change, 200)
	changeStatus(owner, path, 2, "review", 200)
	changeStatus(owner, path, 2, "approved", 200)
	change["baseVersion"] = 2
	change["design"] = testDesign()
	owner.expect("PUT", path, change, 200)
	owner.expect("POST", path+"/canvas", obj{"baseVersion": 3, "revision": 0, "design": imageDesign(canvas)}, 200)
	execute(`UPDATE canvas_drafts SET design=replace(design,'/','\/')`)
	replace := func(since, removed int, text string) {
		t.Helper()
		owner.expect("POST", path+"/live", obj{"since": since, "client": "editor-1", "updates": []any{[]any{[]any{removed, text}}}}, 200)
	}
	replace(0, 4, edits)
	replace(1, len(edits), live)
	preview := string(must(nil, "prune-images"))
	if !strings.Contains(preview, "dry-run projects=1 images=3 bytes=") || strings.Contains(preview, unused) {
		t.Fatal("unexpected preview", preview)
	}
	requireImage(t, owner, strings.TrimPrefix(unused, "/api"), "image/png")
	// Do not trust an earlier preview. New draft references win.
	replace(2, len(live), live+" "+late)
	backup := must(nil, "backup")
	execute(`CREATE TRIGGER stop_partial_delete BEFORE DELETE ON images
 WHEN (SELECT count(*) FROM images)=9 BEGIN SELECT RAISE(ABORT,'forced failure'); END;`)
	if out, err := admin(nil, "prune-images", "--apply"); err == nil || !bytes.Contains(out, []byte("forced failure")) {
		t.Fatalf("expected transaction abort, got %s", out)
	}
	execute("DROP TRIGGER stop_partial_delete")
	for _, src := range []string{unused, unused2} {
		requireImage(t, owner, strings.TrimPrefix(src, "/api"), "image/png")
	}
	if out := string(must(nil, "prune-images", "--apply")); !strings.Contains(out, "deleted projects=1 images=2 bytes=") {
		t.Fatal("unexpected deletion report", out)
	}
	for _, src := range []string{unused, unused2} {
		owner.expect("GET", strings.TrimPrefix(src, "/api"), nil, 404)
	}
	for _, src := range []string{historical, canvas, edits, live, malformed, renewed, late, recent} {
		requireImage(t, owner, strings.TrimPrefix(src, "/api"), "image/png")
	}
	if out := string(must(nil, "prune-images", "--apply")); !strings.Contains(out, "images=0 bytes=0 ") {
		t.Fatal("non-idempotent sweep", out)
	}
	target := filepath.Join(dir, "recovered.db")
	must(backup, "restore", target)
	recovered, err := openStore(target, false)
	if err != nil {
		t.Fatal(err)
	}
	defer recovered.Close()
	for table, want := range map[string]int{"images": 10, "revision_images": 1, "canvas_drafts": 1, "live_documents": 1, "live_edits": 3, "sessions": 0} {
		var count int
		if err := recovered.db.QueryRow("SELECT count(*) FROM " + table).Scan(&count); err != nil || count != want {
			t.Fatalf("restore %s: %d want %d (%v)", table, count, want, err)
		}
	}
}

func imageURI(t *testing.T, mime string, shade uint8) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 2, 1))
	img.SetRGBA(0, 0, color.RGBA{shade, 0, 0, 255})
	img.SetRGBA(1, 0, color.RGBA{0, shade, 0, 255})
	var buf bytes.Buffer
	var err error
	if mime == "image/jpeg" {
		err = jpeg.Encode(&buf, img, nil)
	} else {
		err = png.Encode(&buf, img)
	}
	if err != nil {
		t.Fatal(err)
	}
	buf.WriteString("strip-this-metadata")
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

func TestImageInlineDimensions(t *testing.T) {
	const prefix = "data:image/png;base64,"
	pngURI := imageURI(t, "image/png", 80)
	for _, uri := range []string{
		pngURI, imageURI(t, "image/jpeg", 80),
		"data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA",
		"/images/dock.webp", "/api/projects/example/assets/abc",
	} {
		if !validImage(uri) {
			t.Fatalf("rejected valid image %.40s", uri)
		}
	}
	// Rewrite only the PNG IHDR, with a valid checksum. No large bitmap
	// is allocated to test the guard before decoding.
	dimensions := func(w, h uint32) string {
		raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(pngURI, prefix))
		if err != nil {
			t.Fatal(err)
		}
		binary.BigEndian.PutUint32(raw[16:20], w)
		binary.BigEndian.PutUint32(raw[20:24], h)
		binary.BigEndian.PutUint32(raw[29:33], crc32.ChecksumIEEE(raw[12:29]))
		return prefix + base64.StdEncoding.EncodeToString(raw)
	}
	for _, uri := range []string{
		dimensions(8193, 1), dimensions(1, 8193), dimensions(4000, 2001), dimensions(1<<30, 1<<30),
		prefix + "iVBORw0KGgo=", strings.Replace(pngURI, "image/png", "image/jpeg", 1),
		pngURI + strings.Repeat("A", 550000),
	} {
		if validImage(uri) {
			t.Fatalf("accepted invalid image %.50s", uri)
		}
	}
}

func requireImage(t *testing.T, c apiClient, path, mime string) {
	t.Helper()
	w := c.send("GET", path, nil)
	if w.Code != 200 || w.Header().Get("Content-Type") != mime || w.Header().Get("X-Content-Type-Options") != "nosniff" ||
		!strings.Contains(w.Header().Get("Content-Security-Policy"), "sandbox") || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
		t.Fatalf("unexpected image response %d %v", w.Code, w.Header())
	}
	data := w.Body.Bytes()
	if http.DetectContentType(data) != mime || bytes.Contains(data, []byte("strip-this-metadata")) {
		t.Fatal("image normalization failed")
	}
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		t.Fatal(err)
	}
}

func imageDesign(source string) obj {
	d := testDesign()
	d["pages"].([]obj)[0]["elements"] = []obj{{"id": "photo", "type": "image", "x": 10, "y": 12, "w": 100, "h": 80, "src": source}}
	return d
}

func TestImageVersionAndShareIsolation(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, member, outside := f.register("原型产品"), f.register("评审同事"), f.register("未受邀")
	anon := apiClient{apiFixture: f}
	path := owner.project("插图授权")
	other := owner.project("另一项目")
	role := func(r string) { owner.expect("POST", path+"/members", obj{"name": "评审同事", "role": r}, 200) }
	share := func(version int) string {
		return "/shared/" + owner.read("POST", path+"/shares", obj{"baseVersion": version, "days": 1})["token"].(string)
	}
	role("viewer")
	link1 := share(1)
	ai := owner.token(path, "edit")
	request := obj{"data": imageURI(t, "image/png", 120)}
	anon.expect("POST", path+"/assets", request, 401)
	outside.expect("POST", path+"/assets", request, 404)
	member.expect("POST", path+"/assets", request, 403)
	ai.expect("POST", path+"/assets", request, 403)
	role("editor")
	upload := member.read("POST", path+"/assets", request)
	id := upload["id"].(string)
	src := upload["src"].(string)
	private := "/assets/" + id
	if src != "/api"+path+private || owner.read("POST", path+"/assets", request)["id"] != id || owner.read("POST", other+"/assets", request)["id"] == id {
		t.Fatal("asset path or project-specific deduplication failed")
	}
	var uploader string
	if err := f.s.db.QueryRow(`SELECT u.name FROM images i JOIN users u ON u.id=i.uploaded_by
WHERE i.id=? AND i.project=?`, id, strings.TrimPrefix(path, "/projects/")).Scan(&uploader); err != nil || uploader != "评审同事" {
		t.Fatalf("re-upload changed original attribution: %s, %v", uploader, err)
	}
	requireImage(t, member, path+private, "image/png")
	requireImage(t, owner, path+private, "image/png")
	// An editor's draft can use a staged image, but it must not confer
	// access outside the editor group or change the current snapshot.
	member.expect("POST", path+"/canvas", obj{"baseVersion": 1, "revision": 0, "design": imageDesign(src)}, 200)
	changeStatus(owner, path, 1, "review", 409)
	if owner.read("GET", path, nil)["version"] != float64(1) {
		t.Fatal("shared draft changed snapshot")
	}
	role("commenter")
	member.expect("GET", path+private, nil, 404)
	ai.expect("GET", path+private, nil, 404)
	outside.expect("GET", path+private, nil, 404)
	anon.expect("GET", path+private, nil, 401)
	anon.expect("GET", link1+private, nil, 404)
	owner.expect("GET", other+private, nil, 404)
	change := apiChange(1)
	change["document"] = "![示意图](" + src + ")"
	change["design"] = imageDesign(src)
	owner.expect("PUT", other, change, 400)
	change["canvasRevision"] = 1
	owner.expect("PUT", path, change, 200)
	changeStatus(owner, path, 2, "review", 200)
	changeStatus(owner, path, 2, "approved", 200)
	link2 := share(2)
	requireImage(t, member, path+private, "image/png")
	requireImage(t, ai, path+private, "image/png")
	requireImage(t, anon, link2+private, "image/png")
	anon.expect("GET", link1+private, nil, 404)
	newer := owner.read("POST", path+"/assets", obj{"data": imageURI(t, "image/jpeg", 90)})
	newerPath := "/assets/" + newer["id"].(string)
	anon.expect("GET", link2+newerPath, nil, 404)
	change = apiChange(2)
	change["design"] = imageDesign(newer["src"].(string))
	owner.expect("PUT", path, change, 200)
	link3 := share(3)
	requireImage(t, anon, link3+newerPath, "image/jpeg")
	requireImage(t, member, path+private, "image/png")
	requireImage(t, anon, link2+private, "image/png")
	anon.expect("GET", link2+newerPath, nil, 404)
	anon.expect("GET", link3+private, nil, 404)
	if anon.read("GET", link2, nil)["status"] != "approved" || owner.read("GET", path+"/versions/2", nil)["status"] != "approved" {
		t.Fatal("approved baseline changed")
	}
	for _, s := range owner.list(path + "/shares") {
		if s["version"] == float64(2) {
			owner.expect("DELETE", path+"/shares/"+s["id"].(string), nil, 200)
		}
	}
	anon.expect("GET", link2+private, nil, 404)
	if _, err := f.s.db.Exec("UPDATE shares SET expires=0"); err != nil {
		t.Fatal(err)
	}
	anon.expect("GET", link3+newerPath, nil, 404)
}

func TestImageValidationAndImport(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("迁移负责人")
	path := owner.project("导入素材")
	pngURI := imageURI(t, "image/png", 170)
	jpegURI := imageURI(t, "image/jpeg", 40)
	var wide bytes.Buffer
	if err := png.Encode(&wide, image.NewRGBA(image.Rect(0, 0, 8193, 1))); err != nil {
		t.Fatal(err)
	}
	for _, data := range []string{
		"", "https://example.invalid/image.png", "data:image/svg+xml;base64,PHN2Zy8+", "data:image/png;base64,???",
		"data:image/png;base64,iVBORw0KGgo=", strings.Replace(pngURI, "image/png", "image/jpeg", 1),
		"data:image/png;base64," + base64.StdEncoding.EncodeToString(wide.Bytes()),
		"data:image/png;base64," + strings.Repeat("A", 2796208),
	} {
		owner.expect("POST", path+"/assets", obj{"data": data}, 400)
	}
	// One-pixel VP8 raster, stored as a normalized PNG.
	webp := owner.read("POST", path+"/assets", obj{"data": "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA"})
	requireImage(t, owner, path+"/assets/"+webp["id"].(string), "image/png")
	for _, src := range []string{"/api" + path + "/assets/../bad", "/api" + path + "/assets/asset?name=x", "https://example.invalid/test.png", "data:image/svg+xml;base64,PHN2Zy8+"} {
		change := apiChange(1)
		change["design"] = imageDesign(src)
		owner.expect("PUT", path, change, 400)
	}
	var many strings.Builder
	for i := 0; i < 129; i++ {
		fmt.Fprintf(&many, "![图片](/api%s/assets/id%d)\n", path, i)
	}
	if _, err := imageReferences(many.String(), json.RawMessage(`{"pages":[]}`)); err == nil {
		t.Fatal("too many images were accepted")
	}
	for _, src := range []string{"/api" + path + "/assets/absent", "/api/projects/foreign/assets/cross"} {
		change := apiChange(1)
		change["document"] = "![图片](" + src + ")"
		owner.expect("PUT", path, change, 400)
		change["document"] = "正文"
		change["design"] = imageDesign(src)
		owner.expect("PUT", path, change, 400)
	}
	if len(owner.list(path+"/versions")) != 1 {
		t.Fatal("failed save advanced revision")
	}
	a, b := "/api/projects/sample/assets/a", "/api/projects/sample/assets/ab"
	// Paths in ordinary prose and overlapping ID prefixes must survive import.
	doc := "原始路径 " + a + "\n![图一](" + a + ")\n![图二](" + b + ")"
	files := obj{a: pngURI, b: jpegURI}
	source := obj{"title": "离线副本", "document": doc, "kind": "app", "design": imageDesign(b), "files": files}
	imported := owner.read("POST", "/projects", source)
	newPath := "/projects/" + imported["id"].(string)
	text := imported["document"].(string)
	if !strings.HasPrefix(text, "原始路径 "+a+"\n") {
		t.Fatal("import rewrote unrelated prose", text)
	}
	refs := docImage.FindAllStringSubmatch(text, -1)
	if len(refs) != 2 || refs[0][1] == refs[1][1] {
		t.Fatal("wrong imported references", text)
	}
	for i, r := range refs {
		if !strings.HasPrefix(r[1], "/api"+newPath+"/assets/") {
			t.Fatal("foreign ID retained", r)
		}
		requireImage(t, owner, strings.TrimPrefix(r[1], "/api"), []string{"image/png", "image/jpeg"}[i])
	}
	raw, _ := json.Marshal(imported["design"])
	if !bytes.Contains(raw, []byte(refs[1][1])) {
		t.Fatal("layer and document references diverged")
	}
	for _, invalid := range []obj{{a: pngURI}, {a: pngURI, b: "invalid"}, {a: pngURI, b: jpegURI, "/api/projects/sample/assets/unused": pngURI}, {a: pngURI, b: jpegURI, "not-a-path": pngURI}} {
		source["files"] = invalid
		owner.expect("POST", "/projects", source, 400)
	}
	if len(owner.list("/projects")) != 2 {
		t.Fatal("invalid import left a project behind")
	}
}
