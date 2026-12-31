# Third-party notices

Code and assets in this repository that come from elsewhere, with the license
each carries. Dependencies installed from a package manager are licensed by
their own packages and are listed in the lockfiles.

## Fonts

The font files under `assets/fonts/files/` and `web/src/lib/fonts/` are
distributed under the SIL Open Font License 1.1 (https://openfontlicense.org).
Each family's directory holds an `OFL.txt` with its copyright notice and the
license text. The fonts are not sold by themselves.

| Family | Directory | Upstream |
| --- | --- | --- |
| A2Z (에이투지체) | `a2z` | https://github.com/Freesentation/A2Z |
| D2Coding | `d2coding` | https://github.com/naver/d2codingfont |
| Galmuri | `galmuri` | https://github.com/quiple/galmuri |
| Gowun Batang | `gowun-batang` | https://github.com/yangheeryu/Gowun-Batang |
| Gowun Dodum | `gowun-dodum` | https://github.com/yangheeryu/Gowun-Dodum |
| MaruBuri (마루부리) | `maruburi` | https://hangeul.naver.com/font/maru |
| Paperlogy | `paperlogy` | https://github.com/Freesentation/paperlogy |
| Pretendard | `pretendard` | https://github.com/orioncactus/pretendard |
| Freesentation (프리젠테이션) | `web/src/lib/fonts` | https://github.com/Freesentation/freesentation |

`assets/fonts/files/MANIFEST.txt` records the exact source and version of each
file.

## Vendored code

### Avatar gradient engine

`web/src/lib/avatar-gradient/` is copied from `@outpacelabs/avatars` 0.6.0
(https://avatars.outpacestudios.com/). MIT License, Copyright (c) 2026 Outpace
Studios. The full text is in `web/src/lib/avatar-gradient/LICENSE`.


## Embedding server and model

The company host package carries the LiteRT-LM 0.21.0 library (Apache License
2.0, https://github.com/google-ai-edge/LiteRT-LM), taken from the C API archive
of that release. The archive holds the license, and under `licenses/` the
notices of the code built into the library. The package also carries the text
model of Google's EmbeddingGemma 2 in LiteRT-LM's format, published at
https://huggingface.co/litert-community/embeddinggemma-2-text-270m-litert-lm,
which its model card licenses under Apache-2.0.
`internal/runtime/blueclaw/host_payload_downloads.go` pins both by version and
checksum.

## Speech server and models

The company host package carries audio.cpp v0.9.8 (Apache License 2.0,
Copyright 2026 ShugoAI LLC, https://github.com/0xShug0/audio.cpp), built from
source on Linux by `tools/prepare-audio-server` and taken as the upstream
release on macOS, with its `LICENSE` file beside its programs on Linux. The
arm64 build also carries `libggml-cuda.so`, audio.cpp's own GPU code compiled
with NVIDIA's CUDA 12.6 Toolkit. It loads the CUDA libraries JetPack installed
on the computer, and the package carries none of them.

The package does not carry the speech models. The host downloads them on
first start from https://huggingface.co/audio-cpp/audio.cpp-gguf, pinned in
`internal/runtime/blueclaw/host_assets.go` by commit and checksum:

- Supertonic 3, by Supertone, under the BigScience OpenRAIL-M license. Its use
  restrictions apply to anyone who uses the host's speech, and anyone who
  passes the model on must pass those restrictions on with it.
- Cohere Transcribe 2.0 Nano, by Cohere, under the Apache License 2.0.

## Words model

The package does not carry Google's Gemma 4 E2B. The host downloads it in
LiteRT-LM's format from
https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm, which its
model card licenses under Apache-2.0, the first time a member reaches their
usage limit. `internal/runtime/blueclaw/host_assets.go` pins it by commit and
checksum.

## Database

The company host package carries PostgreSQL 17.12 (PostgreSQL License,
Portions Copyright (c) 1996-2026 PostgreSQL Global Development Group,
https://www.postgresql.org/), built from source by `tools/prepare-postgresql`,
with its `COPYRIGHT` file beside its programs. The macOS build also carries
the libssl and libcrypto of OpenSSL 3.5.9 (Apache License 2.0,
https://www.openssl.org/), with its license as `OPENSSL-LICENSE.txt`; the Linux
build loads the distribution's.
