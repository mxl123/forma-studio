//go:build !production

package main

import (
	"io/fs"
	"os"
)

func siteFS() (fs.FS, error) { return os.DirFS("web/dist"), nil }
