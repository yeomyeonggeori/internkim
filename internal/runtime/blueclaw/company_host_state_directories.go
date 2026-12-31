package blueclaw

import "os"

type CompanyHostDirectory struct {
	Path string
	Mode os.FileMode
}

type CompanyHostOwnedDirectory struct {
	Path  string
	Owner string
	Mode  os.FileMode
}

func (layout CompanyHostLayout) ServiceOwnedDirectories() []CompanyHostOwnedDirectory {
	return []CompanyHostOwnedDirectory{
		{Path: layout.HostAssetStorePath(), Owner: HostAssetsUserName, Mode: 0o755},
		{Path: layout.EmbeddingCachePath(), Owner: EmbeddingUserName, Mode: 0o755},
		{Path: layout.WordsModelStorePath(), Owner: WordsUserName, Mode: 0o755},
		{Path: layout.WordsCachePath(), Owner: WordsUserName, Mode: 0o755},
	}
}

func CompanyHostStateDirectories() []CompanyHostDirectory {
	return []CompanyHostDirectory{
		{Path: CompanyHostStateRoot, Mode: CompanyHostStateRootMode},
		{Path: CompanyHostCompaniesRoot, Mode: CompanyHostStateRootMode},
		{Path: CompanyHostMediaRootPath, Mode: 0o750},
		{Path: CompanyHostMediaBucketPath, Mode: 0o750},
		{Path: CompanyHostBackupsPath, Mode: CompanyHostStateRootMode},
	}
}
