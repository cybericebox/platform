package rbac

// Role is the platform role stored on the account. It gives rights through the grant mirrored from it and decides
// nothing by itself.
type Role string

const (
	RoleSuperAdmin  Role = "super_admin"
	RoleAdmin       Role = "admin"
	RoleAdminViewer Role = "admin_viewer"
	RoleUser        Role = "user"
	RolePublic      Role = "public" // unauthenticated sentinel; never stored
)

// ValidRole reports whether s is an assignable, stored role (excludes public).
func ValidRole(s string) bool {
	switch Role(s) {
	case RoleSuperAdmin, RoleAdmin, RoleAdminViewer, RoleUser:
		return true
	default:
		return false
	}
}

func RolesFromStrings(rolesStrings []string) []Role {
	roles := make([]Role, len(rolesStrings))
	for i, roleString := range rolesStrings {
		roles[i] = Role(roleString)
	}
	return roles
}
