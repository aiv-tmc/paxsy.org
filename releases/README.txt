Put release tarballs here. The installer (install.sh) downloads them from https://paxsy.org/releases/

  paxsy.tar.gz             the latest release (what "curl ... | sh" fetches)
  paxsy-1.0.3.tar.gz       a specific release (VERSION=1.0.3)
  paxsy.tar.gz.sha256      checksums, one per tarball (the installer verifies them)

Each tarball contains one folder with: Makefile, lib/std/, editors/vim/syntax/px.vim, editors/vim/ftdetect/px.vim.

Create a release and its checksum:
  tar -czf paxsy-1.0.3.tar.gz paxsy-1.0.3/
  sha256sum paxsy-1.0.3.tar.gz > paxsy-1.0.3.tar.gz.sha256
  cp paxsy-1.0.3.tar.gz paxsy.tar.gz && sha256sum paxsy.tar.gz > paxsy.tar.gz.sha256
