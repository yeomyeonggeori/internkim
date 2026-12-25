package blueclaw

const (
	boxStopTimeoutSeconds              = 600
	CompanyHostTakeOverServiceName     = "internkim-take-over"
	CompanyHostLiveDatabaseServiceName = "internkim-postgres-live"
	CompanyHostLiveDatabasePath        = CompanyHostDatabaseDataPath + "-live"
)

func CompanyHostBoxServices(layout CompanyHostLayout) []CompanyHostService {
	return []CompanyHostService{
		companyHostBoxService(layout),
		companyHostTakeOverService(layout),
		companyHostLiveDatabaseService(layout),
	}
}

func CompanyHostDeclaredServiceNamed(layout CompanyHostLayout, name string) (CompanyHostService, bool) {
	for _, service := range append(CompanyHostServices(layout), CompanyHostBoxServices(layout)...) {
		if service.Name == name {
			return service, true
		}
	}
	return CompanyHostService{}, false
}

func companyHostBoxService(layout CompanyHostLayout) CompanyHostService {
	return CompanyHostService{
		Name:                BoxServiceName,
		Description:         "internkim box, which a company claims from its own network",
		Command:             []string{layout.CommandPath(), "box"},
		RestartAfterSeconds: 30,
		StopTimeoutSeconds:  boxStopTimeoutSeconds,
	}
}

func companyHostLiveDatabaseService(layout CompanyHostLayout) CompanyHostService {
	return CompanyHostService{
		Name:                CompanyHostLiveDatabaseServiceName,
		Description:         "internkim live copy of the company database, which a standby box keeps",
		Command:             layout.DataServiceCommand("postgres-live"),
		Account:             CompanyHostDatabaseUser,
		RestartAfterSeconds: 5,
		StartsOnlyWhenAsked: true,
	}
}

func companyHostTakeOverService(layout CompanyHostLayout) CompanyHostService {
	return CompanyHostService{
		Name:                CompanyHostTakeOverServiceName,
		Description:         "internkim take-over, which restores the company onto this box",
		Command:             []string{layout.CommandPath(), "restore", "--taking-over"},
		StartsOnlyWhenAsked: true,
	}
}
