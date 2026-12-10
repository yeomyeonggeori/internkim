package blueclaw

import (
	"fmt"
	"slices"
)

type LinkedLibrary struct {
	Soname   string
	Is64Bit  bool
	LinkedBy string
}

type HostSharedLibrary struct {
	Sonames        []string
	DebianPackages []string
	PacmanPackage  string
	IsGlibc        bool
}

var hostSharedLibraries = []HostSharedLibrary{
	{
		Sonames: []string{"libc.so.6", "libm.so.6", "libdl.so.2", "libpthread.so.0", "librt.so.1", "ld-linux-x86-64.so.2", "ld-linux-aarch64.so.1"},
		IsGlibc: true,
	},
	{Sonames: []string{"libgcc_s.so.1"}, DebianPackages: []string{"libgcc-s1"}, PacmanPackage: "gcc-libs"},
	{Sonames: []string{"libstdc++.so.6"}, DebianPackages: []string{"libstdc++6"}, PacmanPackage: "gcc-libs"},
	{Sonames: []string{"libssl.so.3", "libcrypto.so.3"}, DebianPackages: []string{"libssl3t64", "libssl3"}, PacmanPackage: "openssl-3"},
	{Sonames: []string{"libz.so.1"}, DebianPackages: []string{"zlib1g"}, PacmanPackage: "zlib"},
	{Sonames: []string{"libfontconfig.so.1"}, DebianPackages: []string{"libfontconfig1"}, PacmanPackage: "fontconfig"},
}

func HostSharedLibraries() []HostSharedLibrary {
	return append([]HostSharedLibrary(nil), hostSharedLibraries...)
}

type DeclaredLibrary struct {
	Linked     LinkedLibrary
	SuppliedBy HostSharedLibrary
}

func DeclareLinkedLibraries(linked []LinkedLibrary) ([]DeclaredLibrary, error) {
	declared := []DeclaredLibrary{}
	for _, library := range linked {
		row, isDeclared := hostSharedLibrarySupplying(library.Soname)
		if !isDeclared {
			return nil, fmt.Errorf(
				"%s links %s, which the package does not carry and no row of hostSharedLibraries supplies; "+
					"add the row naming the Debian and Arch packages that hold it", library.LinkedBy, library.Soname)
		}
		declared = append(declared, DeclaredLibrary{Linked: library, SuppliedBy: row})
	}
	return declared, nil
}

func hostSharedLibrarySupplying(soname string) (HostSharedLibrary, bool) {
	for _, row := range hostSharedLibraries {
		if slices.Contains(row.Sonames, soname) {
			return row, true
		}
	}
	return HostSharedLibrary{}, false
}

func HostPackageDependsWithLibraries(manager PackageManager, libraries []DeclaredLibrary) []string {
	depends := HostPackageDependsFor(manager)
	for _, library := range libraries {
		depends = appendOnce(depends, library.dependencyFor(manager))
	}
	return depends
}

func (library DeclaredLibrary) dependencyFor(manager PackageManager) string {
	if manager == PackageManagerDnf {
		return library.Linked.rpmCapability()
	}
	if library.SuppliedBy.IsGlibc {
		return glibcDependencyFor(manager)
	}
	if manager == PackageManagerPacman {
		return library.SuppliedBy.PacmanPackage
	}
	return dependencyExpression(manager, library.SuppliedBy.DebianPackages)
}

// rpm's elfdeps (tools/elfdeps.c in rpm-software-management/rpm) writes a
// 64-bit ELF's soname dependency as "soname()(64bit)".
func (library LinkedLibrary) rpmCapability() string {
	if library.Is64Bit {
		return library.Soname + "()(64bit)"
	}
	return library.Soname
}
