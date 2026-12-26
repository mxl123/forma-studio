package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"
	"regexp"
	"strings"
	"time"

	_ "golang.org/x/image/webp"
)

// Blobs are deduplicated inside one ACL boundary. Public access must walk a
// specific share -> pinned revision -> reference, never just a project ID.
const assetSchema = `
CREATE TABLE IF NOT EXISTS images (
 project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 hash BLOB NOT NULL,
 mime TEXT NOT NULL,
 content BLOB NOT NULL,
 uploaded_by TEXT NOT NULL REFERENCES users(id),
 created TEXT NOT NULL,
 PRIMARY KEY(project,id),
 UNIQUE(project,hash)
) STRICT;
CREATE TABLE IF NOT EXISTS revision_images (
 project TEXT NOT NULL,
 version INTEGER NOT NULL,
 image_id TEXT NOT NULL,
 PRIMARY KEY(project,version,image_id),
 FOREIGN KEY(project,version) REFERENCES revisions(project,version) ON DELETE CASCADE,
 FOREIGN KEY(project,image_id) REFERENCES images(project,id)
) STRICT;
CREATE INDEX IF NOT EXISTS revision_images_asset ON revision_images(project,image_id);`

var projectImage = regexp.MustCompile(`^/api/projects/([A-Za-z0-9_-]{1,64})/assets/([A-Za-z0-9_-]{1,64})$`)
var docImage = regexp.MustCompile(`!\[[^\]\n]*\]\((/api/projects/[A-Za-z0-9_-]{1,64}/assets/[A-Za-z0-9_-]{1,64})\)`)

func imagePrefix(id string) string { return "/api/projects/" + id + "/assets/" }

type picture struct {
	mime string
	data []byte
}
type assetMeta struct {
	ID  string `json:"id"`
	Src string `json:"src"`
}

// Check dimensions before expanding any pixels, including legacy inline
// prototype images. Bound each side first to avoid integer overflow.
func rasterHeader(raw []byte, head string) (image.Config, string, bool) {
	cfg, kind, err := image.DecodeConfig(bytes.NewReader(raw))
	valid := err == nil && head == "data:image/"+kind+";base64" && cfg.Width > 0 && cfg.Height > 0 &&
		cfg.Width <= 8192 && cfg.Height <= 8192 && cfg.Width*cfg.Height <= 8000000
	return cfg, kind, valid
}

func normalizeRaster(data string) (picture, error) {
	invalid := bad("请上传有效的 PNG、JPEG 或 WebP 图片，单张不超过 2 MiB，最多 800 万像素")
	head, payload, ok := strings.Cut(data, ",")
	if !ok || !oneOf(head, "data:image/png;base64 data:image/jpeg;base64 data:image/webp;base64") || len(payload) > 2796204 {
		return picture{}, invalid
	}
	raw, err := base64.StdEncoding.DecodeString(payload)
	if err != nil || len(raw) > 2<<20 {
		return picture{}, invalid
	}
	cfg, kind, ok := rasterHeader(raw, head)
	if !ok {
		return picture{}, invalid
	}
	// Decode and re-encode pixels. Avoid storing EXIF, trailing data or markup.
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil || img.Bounds().Dx() != cfg.Width || img.Bounds().Dy() != cfg.Height {
		return picture{}, invalid
	}
	var out bytes.Buffer
	mime := "image/png"
	if kind == "jpeg" {
		mime = "image/jpeg"
		err = jpeg.Encode(&out, img, &jpeg.Options{Quality: 93})
	} else {
		encoder := png.Encoder{CompressionLevel: png.BestSpeed}
		err = encoder.Encode(&out, img)
		if out.Len() > 2<<20 {
			if opaque, ok := img.(interface{ Opaque() bool }); ok && opaque.Opaque() {
				out.Reset()
				mime = "image/jpeg"
				err = jpeg.Encode(&out, img, &jpeg.Options{Quality: 90})
			}
		}
	}
	if err != nil || out.Len() > 2<<20 {
		return picture{}, bad("标准化后的图片超过 2 MiB，请缩小尺寸再上传")
	}
	return picture{mime, out.Bytes()}, nil
}

func (q *request) putImage(data string) (assetMeta, error) {
	var info assetMeta
	img, err := normalizeRaster(data)
	if err != nil {
		return info, err
	}
	hash := sha256.Sum256(img.data)
	// A duplicate upload may renew a staged image's retention window.
	// The first uploader remains the author, including before publication.
	if _, err = q.tx.Exec(`INSERT INTO images(project,id,hash,mime,content,uploaded_by,created)
 VALUES(?,?,?,?,?,?,?) ON CONFLICT(project,hash) DO UPDATE SET created=excluded.created
 WHERE NOT EXISTS(SELECT 1 FROM revision_images r WHERE r.project=images.project AND r.image_id=images.id)`, q.project, rand.Text(), hash[:], img.mime, img.data, q.user.ID, timestamp()); err != nil {
		return info, err
	}
	var used int
	if err = q.tx.QueryRow("SELECT id,(SELECT sum(length(content)) FROM images WHERE project=?) FROM images WHERE project=? AND hash=?", q.project, q.project, hash[:]).Scan(&info.ID, &used); err != nil {
		return info, err
	}
	if used > 256<<20 {
		return info, bad("项目图片已达到 256 MiB 容量上限")
	}
	info.Src = imagePrefix(q.project) + info.ID
	return info, nil
}

func addImage(q *request) (any, error) {
	var body struct{ Data string }
	if err := decode(q.Request, &body); err != nil {
		return nil, err
	}
	info, err := q.putImage(body.Data)
	if err != nil {
		return nil, err
	}
	return info, q.event("上传项目图片")
}

func streamImage(w http.ResponseWriter, img picture, err error) {
	if err != nil {
		respond(w, nil, err)
		return
	}
	w.Header().Set("Content-Type", img.mime)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Write(img.data)
}

func (s *store) imageRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projects/{id}/assets/{asset}", func(w http.ResponseWriter, r *http.Request) {
		var img picture
		_, err := s.dispatch(r, "viewer", true, func(q *request) (any, error) {
			// A draft upload is only visible to editors, never to a read-only AI or an observer.
			return nil, q.tx.QueryRow(`SELECT mime,content FROM images i WHERE i.project=? AND i.id=?
   AND (? OR EXISTS (SELECT 1 FROM revision_images v WHERE v.project=i.project AND v.image_id=i.id))`,
				q.project, q.PathValue("asset"), q.tokenID == "" && rank[q.role] >= rank["editor"]).Scan(&img.mime, &img.data)
		})
		streamImage(w, img, err)
	})
	mux.HandleFunc("GET /api/shared/{token}/assets/{asset}", func(w http.ResponseWriter, r *http.Request) {
		var img picture
		err := s.readers.QueryRowContext(r.Context(), `SELECT i.mime,i.content FROM shares s
   JOIN revision_images v ON s.project=v.project AND s.version=v.version
   JOIN images i ON i.project=v.project AND i.id=v.image_id
   WHERE s.digest=? AND s.expires>? AND v.image_id=?`, digest(r.PathValue("token")), time.Now().Unix(), r.PathValue("asset")).Scan(&img.mime, &img.data)
		streamImage(w, img, err)
	})
}

// Collect references from the exact saved content. An image from a different
// project cannot be smuggled into this workspace by copying a private URL.
func imageReferences(document string, raw json.RawMessage) (map[string]bool, error) {
	refs := map[string]bool{}
	for _, parts := range docImage.FindAllStringSubmatch(document, -1) {
		refs[parts[1]] = true
	}
	var design struct {
		Pages []struct{ Elements []struct{ Src string } }
	}
	if err := json.Unmarshal(raw, &design); err != nil {
		return nil, bad("原型无法解析")
	}
	for _, page := range design.Pages {
		for _, layer := range page.Elements {
			if projectImage.MatchString(layer.Src) {
				refs[layer.Src] = true
			}
		}
	}
	if len(refs) > 128 {
		return nil, bad("每个版本最多引用 128 张项目图片")
	}
	return refs, nil
}

// Only call this on validated canvases. Without either the literal asset
// path or a JSON escape a layer cannot refer to a project asset. Keep the
// document scan and reference limit even when the canvas is image-free.
func validatedImageIDs(project, document string, raw json.RawMessage) ([]any, error) {
	if !bytes.Contains(raw, []byte("/assets/")) && bytes.IndexByte(raw, '\\') < 0 {
		if document == "" {
			return nil, nil
		}
		raw = json.RawMessage(`{}`)
	}
	refs, err := imageReferences(document, raw)
	if err != nil {
		return nil, err
	}
	ids := make([]any, 0, len(refs))
	prefix := imagePrefix(project)
	for src := range refs {
		id, ok := strings.CutPrefix(src, prefix)
		if !ok {
			return nil, bad("图片不属于本项目，请重新上传")
		}
		ids = append(ids, id)
	}
	return ids, nil
}

// The IN list is bounded by imageReferences. Identifiers are always parameters.
func imagePlaceholders(ids []any) string {
	return strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
}

// A shared canvas may show staged uploads, but only from the same project.
func (q *request) validateCanvasImages(raw json.RawMessage) error {
	ids, err := validatedImageIDs(q.project, "", raw)
	if err != nil || len(ids) == 0 {
		return err
	}
	var found int
	args := append([]any{q.project}, ids...)
	if err := q.tx.QueryRow("SELECT count(*) FROM images WHERE project=? AND id IN ("+imagePlaceholders(ids)+")", args...).Scan(&found); err != nil {
		return err
	}
	if found != len(ids) {
		return bad("找不到项目图片，请重新上传")
	}
	return nil
}

func (q *request) pinImages(c change, n int) error {
	ids, err := validatedImageIDs(q.project, *c.Document, c.Design)
	if err != nil || len(ids) == 0 {
		return err
	}
	args := append([]any{n, q.project}, ids...)
	query := `INSERT INTO revision_images(project,version,image_id)
 SELECT i.project,?,i.id FROM images i WHERE i.project=? AND i.id IN (` + imagePlaceholders(ids) + `)`
	if q.tokenID != "" {
		query += ` AND EXISTS(SELECT 1 FROM revision_images v WHERE v.project=i.project AND v.image_id=i.id)`
	}
	result, err := q.tx.Exec(query, args...)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count != int64(len(ids)) {
		return bad("找不到项目图片，请重新上传")
	}
	return nil
}

// Offline exports embed only referenced pictures. Re-import mints fresh IDs
// in the destination project atomically with its first version.
func (q *request) importImages(c *change, files map[string]string) error {
	if len(files) > 128 {
		return bad("导入图片过多")
	}
	if len(files) == 0 {
		return nil
	}
	refs, err := imageReferences(*c.Document, c.Design)
	if err != nil {
		return err
	}
	if len(refs) != len(files) {
		return bad("导入文件的图片与引用不匹配")
	}
	var design map[string]any
	if err := json.Unmarshal(c.Design, &design); err != nil {
		return bad("原型无法解析")
	}
	replacements := make(map[string]string, len(files))
	for old, data := range files {
		if !refs[old] {
			return bad("无效的图片路径")
		}
		meta, err := q.putImage(data)
		if err != nil {
			return err
		}
		replacements[old] = meta.Src
	}
	// Only rewrite canonical references. Keep pasted paths and IDs that
	// happen to be prefixes of other IDs intact.
	*c.Document = docImage.ReplaceAllStringFunc(*c.Document, func(token string) string {
		parts := docImage.FindStringSubmatchIndex(token)
		return token[:parts[2]] + replacements[token[parts[2]:parts[3]]] + token[parts[3]:]
	})
	for _, item := range design["pages"].([]any) {
		for _, el := range item.(map[string]any)["elements"].([]any) {
			layer := el.(map[string]any)
			if replacement, ok := replacements[str(layer["src"])]; ok {
				layer["src"] = replacement
			}
		}
	}
	raw, err := json.Marshal(design)
	if err != nil {
		return err
	}
	c.Design = raw
	return c.validate()
}
