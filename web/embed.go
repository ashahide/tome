// Package web holds the page shell and static assets, compiled into the binary.
package web

import "embed"

//go:embed index.html sheet.html static
var FS embed.FS
