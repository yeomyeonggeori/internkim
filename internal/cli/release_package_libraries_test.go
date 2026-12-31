package cli

import (
	"bytes"
	"debug/elf"
	"encoding/binary"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/goreleaser/nfpm/v2"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func writeLinkedELF(t *testing.T, path string, soname string, needed ...string) {
	t.Helper()
	dynamicStrings := []byte{0}
	entries := []elf.Dyn64{}
	addString := func(tag elf.DynTag, value string) {
		entries = append(entries, elf.Dyn64{Tag: int64(tag), Val: uint64(len(dynamicStrings))})
		dynamicStrings = append(append(dynamicStrings, value...), 0)
	}
	if soname != "" {
		addString(elf.DT_SONAME, soname)
	}
	for _, library := range needed {
		addString(elf.DT_NEEDED, library)
	}
	entries = append(entries, elf.Dyn64{Tag: int64(elf.DT_NULL)})
	sectionNames := []byte("\x00.dynstr\x00.dynamic\x00.shstrtab\x00")

	const headerSize = 64
	stringsOffset := uint64(headerSize)
	dynamicOffset := alignTo8(stringsOffset + uint64(len(dynamicStrings)))
	dynamicSize := uint64(len(entries) * 16)
	namesOffset := dynamicOffset + dynamicSize
	sectionsOffset := alignTo8(namesOffset + uint64(len(sectionNames)))

	var image bytes.Buffer
	header := elf.Header64{
		Type: uint16(elf.ET_DYN), Machine: uint16(elf.EM_X86_64), Version: uint32(elf.EV_CURRENT),
		Shoff: sectionsOffset, Ehsize: headerSize, Phentsize: 56, Shentsize: 64, Shnum: 4, Shstrndx: 3,
	}
	copy(header.Ident[:], elf.ELFMAG)
	header.Ident[elf.EI_CLASS] = byte(elf.ELFCLASS64)
	header.Ident[elf.EI_DATA] = byte(elf.ELFDATA2LSB)
	header.Ident[elf.EI_VERSION] = byte(elf.EV_CURRENT)
	sections := []elf.Section64{
		{},
		{Name: 1, Type: uint32(elf.SHT_STRTAB), Off: stringsOffset, Size: uint64(len(dynamicStrings)), Addralign: 1},
		{Name: 9, Type: uint32(elf.SHT_DYNAMIC), Off: dynamicOffset, Size: dynamicSize, Link: 1, Entsize: 16, Addralign: 8},
		{Name: 18, Type: uint32(elf.SHT_STRTAB), Off: namesOffset, Size: uint64(len(sectionNames)), Addralign: 1},
	}
	for _, part := range []any{header, dynamicStrings, padding(stringsOffset+uint64(len(dynamicStrings)), dynamicOffset), entries, sectionNames, padding(namesOffset+uint64(len(sectionNames)), sectionsOffset), sections} {
		if errorValue := binary.Write(&image, binary.LittleEndian, part); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	if errorValue := os.MkdirAll(filepath.Dir(path), 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(path, image.Bytes(), 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func alignTo8(offset uint64) uint64 {
	return (offset + 7) &^ 7
}

func padding(from uint64, to uint64) []byte {
	return make([]byte, to-from)
}

func carriedDatabaseTree(t *testing.T, programNeeds ...string) packagedFile {
	t.Helper()
	tree := t.TempDir()
	writeLinkedELF(t, filepath.Join(tree, "bin", "postgres"), "", programNeeds...)
	writeLinkedELF(t, filepath.Join(tree, "lib", "libpq.so.5.17"), "libpq.so.5", "libssl.so.3", "libcrypto.so.3", "libc.so.6")
	if errorValue := os.Symlink("libpq.so.5.17", filepath.Join(tree, "lib", "libpq.so.5")); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filepath.Join(tree, "lib", "empty.conf"), nil, 0o644); errorValue != nil {
		t.Fatal(errorValue)
	}
	return packagedFile{SourcePath: tree, Destination: "/opt/internkim/postgresql", Mode: 0o755, IsDirectoryTree: true}
}

func TestEveryFormatAsksForTheLibrariesItsProgramsLinkAndDoNotCarry(t *testing.T) {
	packaged := []packagedFile{carriedDatabaseTree(t, "libssl.so.3", "libpq.so.5", "libz.so.1", "libc.so.6")}
	libraries, errorValue := librariesThePackageNeeds(packaged)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	wanted := map[string][]string{
		"rpm":       {"libssl.so.3()(64bit)", "libcrypto.so.3()(64bit)", "libz.so.1()(64bit)", "libc.so.6()(64bit)"},
		"deb":       {"libssl3t64 | libssl3", "zlib1g"},
		"archlinux": {"openssl-3", "zlib"},
	}
	for _, format := range linuxPackageFormats() {
		depends := linuxPackageInformation(format, packageTargets[1], "1.2.3", linuxPayload{Libraries: libraries}, nfpm.Scripts{}).Depends
		for _, library := range wanted[format.Name] {
			if !slices.Contains(depends, library) {
				t.Errorf("the %s package's depends %v leave out %s, which its programs link", format.Name, depends, library)
			}
		}
		if slices.ContainsFunc(depends, func(name string) bool { return strings.Contains(name, "libpq") }) {
			t.Errorf("the %s package carries libpq.so.5 and still asks the distribution for it: %v", format.Name, depends)
		}
	}
}

func TestOnlyTheSpeechServersGPUModuleMayLinkCUDA(t *testing.T) {
	tree := t.TempDir()
	server := filepath.Join(tree, blueclaw.SpeechServerProgramName)
	writeLinkedELF(t, server, "", "libc.so.6")
	writeLinkedELF(t, filepath.Join(tree, blueclaw.SpeechServerGPUModuleName), "", "libcudart.so.12", "libc.so.6")
	packaged := []packagedFile{{SourcePath: tree, Destination: "/opt/internkim/audio.cpp", Mode: 0o755, IsDirectoryTree: true}}

	libraries, errorValue := librariesThePackageNeeds(packaged)
	if errorValue != nil || len(libraries) != 1 {
		t.Fatalf("a computer without CUDA is asked for %v: %v", libraries, errorValue)
	}

	writeLinkedELF(t, server, "", "libcudart.so.12", "libc.so.6")
	if _, errorValue := librariesThePackageNeeds(packaged); errorValue == nil {
		t.Fatal("a speech server that starts only where CUDA is installed was packaged")
	}
}

func TestAProgramLinkingALibraryNoRowSuppliesIsRefused(t *testing.T) {
	packaged := []packagedFile{carriedDatabaseTree(t, "libunheard.so.7")}
	_, errorValue := librariesThePackageNeeds(packaged)
	if errorValue == nil {
		t.Fatal("a package whose program links a library nobody declared was built")
	}
	for _, wanted := range []string{"/opt/internkim/postgresql/bin/postgres", "libunheard.so.7"} {
		if !strings.Contains(errorValue.Error(), wanted) {
			t.Errorf("the refusal does not name %s: %v", wanted, errorValue)
		}
	}
}
