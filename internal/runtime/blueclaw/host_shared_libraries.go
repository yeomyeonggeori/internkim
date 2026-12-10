package blueclaw

import (
	"fmt"
	"slices"
)

// LinkedLibrary is a shared library a program in the package links and the
// package does not carry, named by the soname the program's ELF records.
type LinkedLibrary struct {
	Soname   string
	Is64Bit  bool
	LinkedBy string
}

// HostSharedLibrary is a library a distribution supplies to the programs the
// package carries. rpm asks for a library by its soname, so only Debian's and
// Arch's package names are written here.
type HostSharedLibrary struct {
	Sonames        []string
	DebianPackages []string
	PacmanPackage  string
	// IsTheCLibrary is glibc, which every format already asks for at the
	// floor HostGlibcMinimum.
	IsTheCLibrary bool
}

var hostSharedLibraries = []HostSharedLibrary{
	{
		Sonames:       []string{"libc.so.6", "libm.so.6", "libdl.so.2", "libpthread.so.0", "librt.so.1", "ld-linux-x86-64.so.2", "ld-linux-aarch64.so.1"},
		IsTheCLibrary: true,
	},
	{Sonames: []string{"libgcc_s.so.1"}, DebianPackages: []string{"libgcc-s1"}, PacmanPackage: "gcc-libs"},
	{Sonames: []string{"libstdc++.so.6"}, DebianPackages: []string{"libstdc++6"}, PacmanPackage: "gcc-libs"},
	{Sonames: []string{"libssl.so.3", "libcrypto.so.3"}, DebianPackages: []string{"libssl3t64", "libssl3"}, PacmanPackage: "openssl-3"},
	{Sonames: []string{"libz.so.1"}, DebianPackages: []string{"zlib1g"}, PacmanPackage: "zlib"},
	{Sonames: []string{"libfontconfig.so.1"}, DebianPackages: []string{"libfontconfig1"}, PacmanPackage: "fontconfig"},
}

// HostSharedLibraries is every library the distribution is expected to supply.
func HostSharedLibraries() []HostSharedLibrary {
	return append([]HostSharedLibrary(nil), hostSharedLibraries...)
}

// DeclaredLibrary is a linked library together with the row that says which
// package supplies it.
type DeclaredLibrary struct {
	Linked     LinkedLibrary
	SuppliedBy HostSharedLibrary
}

// DeclareLinkedLibraries finds each linked library's row, and refuses a library
// no row supplies: a package that cannot name what its programs load installs
// programs that do not start.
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

// HostPackageDependsWithLibraries is the whole host as one manager's
// dependency list: the dependency table, then every library the carried
// programs link.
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
	if library.SuppliedBy.IsTheCLibrary {
		return glibcDependencyFor(manager)
	}
	if manager == PackageManagerPacman {
		return library.SuppliedBy.PacmanPackage
	}
	return dependencyExpression(manager, library.SuppliedBy.DebianPackages)
}

// rpmCapability is the name rpm's own dependency generator gives a soname, and
// the one every rpm distribution's library package provides.
func (library LinkedLibrary) rpmCapability() string {
	if library.Is64Bit {
		return library.Soname + "()(64bit)"
	}
	return library.Soname
}
