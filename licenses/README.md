# Supplemental license sources

The release generator reads license and notice files from the locked Cargo
archives. Some publishers keep them only at the repository root. The following
copies supplement those archives. Check the upstream revision in
`.cargo_vcs_info.json` when upgrading each crate.

| File | Source |
| --- | --- |
| Apache-2.0.txt | LICENSE-APACHE in libgit2-sys 0.19.0+2.0.0, used for crates offering Apache-2.0 |
| alloc-stdlib-0.3.0.txt | [Dropbox LICENSE](https://github.com/dropbox/rust-alloc-no-stdlib/blob/0a81fd6928ea3b33c8cd484aa4575d50ffb98012/LICENSE) |
| dlopen2-0.8.2.txt | [dlopen2 and derive macro LICENSE](https://github.com/OpenByteDev/dlopen2/blob/cc80e4a0a90d499b677fdf7743699b4b3a43a989/LICENSE) |
| number_prefix-0.4.0.txt | [number_prefix LICENCE](https://github.com/ogham/rust-number-prefix/blob/eb6ebd215d50df1b199737f0356b988bebaedc84/LICENCE) |
| roman-numerals-rs-3.1.0.txt | [Upstream LICENCE.rst](https://github.com/AA-Turner/roman-numerals/blob/ec81337f99d8b557a6fce10f674c054050551444/LICENCE.rst) |
| objc2-0.6.5.txt | [Workspace licensing statement](https://github.com/madsmtm/objc2/blob/d7d2fa23ceaa5e6096c923b081040e5d81b3b9df/LICENSE.md), identical in the four MIT-only revisions. The statement links to MIT. We appended the MIT terms and a collective author credit. |
| webview2-com-0.39.1.txt | [Rust bindings LICENSE](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE) |
| WebView2-1.0.3800.47.txt | LICENSE.txt and NOTICE.txt from [Microsoft’s SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47). Its x64 WebView2LoaderStatic.lib matches the file in webview2-com-sys 0.39.1. |

Recheck native payloads separately from their wrappers. For example, compare the
SDK loader with the one in the crate and check the ONNX Runtime package for
changes to its license and third-party notices. Review additional system libraries
copied by each installer, especially AppImage, on the build host.

The Pagefind 1.6.0 npm package includes `LICENSE/LICENSE` and
`LICENSE/LICENSE-vscode-ripgrep`. Both appear in pagefind-1.6.0.txt because
the matching @pagefind/default-ui package omits its license file.
