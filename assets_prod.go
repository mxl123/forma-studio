//go:build production

package main

import (
	"embed"
	"io/fs"
)

//go:embed web/dist
var assets embed.FS

func siteFS() (fs.FS, error) { return fs.Sub(assets, "web/dist") }
