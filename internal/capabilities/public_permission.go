package capabilities

import (
	"slices"

	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const (
	PublicPermissionRead   = "read"
	PublicPermissionWrite  = "write"
	PublicPermissionDelete = "delete"
)

func PublicPermissions() []string {
	return []string{
		PublicPermissionRead,
		PublicPermissionWrite,
		PublicPermissionDelete,
	}
}

func PublicPermissionFor(sideEffectClass string) string {
	switch sideEffectClass {
	case capabilityprotocol.SideEffectRead, capabilityprotocol.SideEffectComputation:
		return PublicPermissionRead
	case capabilityprotocol.SideEffectDestructive:
		return PublicPermissionDelete
	}
	if capabilityprotocol.IsSideEffectClass(sideEffectClass) {
		return PublicPermissionWrite
	}
	return PublicPermissionDelete
}

func ReachesPublicPermission(held []string, asked string) bool {
	ladder := PublicPermissions()
	return slices.ContainsFunc(held, func(permission string) bool {
		return slices.Index(ladder, permission) >= slices.Index(ladder, asked)
	})
}
