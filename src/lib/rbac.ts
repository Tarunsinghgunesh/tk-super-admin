export type VaultRole = "super_admin" | "manager" | "account_manager" | "media";

export interface TeamMemberProfile {
  id: string;
  name: string;
  designation: string;
  role: VaultRole;
  primaryEmail: string;
  aliases: string[];
  phone: string;
  instagram: string;
  photo: string;
}

export const TEAM_ROSTER: TeamMemberProfile[] = [
  {
    id: "tarun-singh",
    name: "Tarun Singh",
    designation: "Founder & Super Admin",
    role: "super_admin",
    primaryEmail: "founder@tkwebsolutions.in",
    aliases: ["founder@tkwebsolutions.in", "tarun@tkwebsolutions.in"],
    phone: "+91 90793 68240",
    instagram: "@tkwebsolutions_official.in",
    photo: "/images/team/tarun-singh.webp",
  },
  {
    id: "krishna-lodhi",
    name: "Krishna Lodhi",
    designation: "Manager",
    role: "manager",
    primaryEmail: "manager@tkwebsolutions.in",
    aliases: ["manager@tkwebsolutions.in", "krishna@tkwebsolutions.in"],
    phone: "+91 8279293823",
    instagram: "@Krishna_.rajput008",
    photo: "/images/team/krishna-lodhi.webp",
  },
  {
    id: "dinesh-suman",
    name: "Dinesh Suman",
    designation: "Account Manager",
    role: "account_manager",
    primaryEmail: "dinesh@tkwebsolutions.in",
    aliases: ["dinesh@tkwebsolutions.in"],
    phone: "+91 93768 33878",
    instagram: "@the_dinesh_rj02",
    photo: "/images/team/dinesh-suman.webp",
  },
  {
    id: "anirudh-singh",
    name: "Anirudh Singh",
    designation: "Media Head",
    role: "media",
    primaryEmail: "studio@tkwebsolutions.in",
    aliases: ["studio@tkwebsolutions.in", "anirudh@tkwebsolutions.in"],
    phone: "+91 8209071700",
    instagram: "@anirudh_lohagarh",
    photo: "/images/team/anirudh-singh.webp",
  },
  {
    id: "prince",
    name: "Prince",
    designation: "Media Team",
    role: "media",
    primaryEmail: "prince@tkwebsolutions.in",
    aliases: ["prince@tkwebsolutions.in"],
    phone: "+91 97858 70744",
    instagram: "@prince_lohargarh_008",
    photo: "/images/team/prince.webp",
  },
];

export const ALLOWED_DOMAIN = "@tkwebsolutions.in";

export function resolveAuthorizedMemberByEmail(email: string): TeamMemberProfile | null {
  const clean = email.trim().toLowerCase();
  if (!clean.endsWith(ALLOWED_DOMAIN)) {
    return null;
  }
  return (
    TEAM_ROSTER.find(
      (m) =>
        m.primaryEmail.toLowerCase() === clean ||
        m.aliases.some((a) => a.toLowerCase() === clean)
    ) || null
  );
}

export interface RolePermissions {
  canViewOverview: boolean;
  canManageLeadsAndInbox: boolean;
  canManageClients: boolean;
  canCreateDocs: boolean;
  canEditOrDeleteDocs: boolean;
  canVerifyOrSettlePayments: boolean;
  canGenerateCustomUpiLink: boolean;
  canShareApprovedLinksOnly: boolean;
  canViewCashbookAndAgencyFund: boolean;
  canEditCashbookAndPetrol: boolean;
  canApprovePayouts: boolean;
  canViewOwnPayouts: boolean;
  canAssignAnyTask: boolean;
  canOverrideTaskStatus: boolean;
  canManageSettings: boolean;
}

export function getRolePermissions(role: VaultRole): RolePermissions {
  switch (role) {
    case "super_admin":
      return {
        canViewOverview: true,
        canManageLeadsAndInbox: true,
        canManageClients: true,
        canCreateDocs: true,
        canEditOrDeleteDocs: true,
        canVerifyOrSettlePayments: true,
        canGenerateCustomUpiLink: true,
        canShareApprovedLinksOnly: true,
        canViewCashbookAndAgencyFund: true,
        canEditCashbookAndPetrol: true,
        canApprovePayouts: true,
        canViewOwnPayouts: true,
        canAssignAnyTask: true,
        canOverrideTaskStatus: true,
        canManageSettings: true,
      };
    case "manager":
      return {
        canViewOverview: true,
        canManageLeadsAndInbox: true,
        canManageClients: true,
        canCreateDocs: true,
        canEditOrDeleteDocs: false,
        canVerifyOrSettlePayments: false,
        canGenerateCustomUpiLink: false,
        canShareApprovedLinksOnly: true,
        canViewCashbookAndAgencyFund: false,
        canEditCashbookAndPetrol: false,
        canApprovePayouts: false,
        canViewOwnPayouts: true,
        canAssignAnyTask: true,
        canOverrideTaskStatus: false,
        canManageSettings: false,
      };
    case "account_manager":
      return {
        canViewOverview: true,
        canManageLeadsAndInbox: false,
        canManageClients: false,
        canCreateDocs: false,
        canEditOrDeleteDocs: false,
        canVerifyOrSettlePayments: true,
        canGenerateCustomUpiLink: true,
        canShareApprovedLinksOnly: true,
        canViewCashbookAndAgencyFund: true,
        canEditCashbookAndPetrol: true,
        canApprovePayouts: true,
        canViewOwnPayouts: true,
        canAssignAnyTask: false,
        canOverrideTaskStatus: false,
        canManageSettings: false,
      };
    case "media":
      return {
        canViewOverview: true,
        canManageLeadsAndInbox: false,
        canManageClients: false,
        canCreateDocs: false,
        canEditOrDeleteDocs: false,
        canVerifyOrSettlePayments: false,
        canGenerateCustomUpiLink: false,
        canShareApprovedLinksOnly: false,
        canViewCashbookAndAgencyFund: false,
        canEditCashbookAndPetrol: false,
        canApprovePayouts: false,
        canViewOwnPayouts: true,
        canAssignAnyTask: false,
        canOverrideTaskStatus: false,
        canManageSettings: false,
      };
  }
}

export function canAccessRoute(role: VaultRole, pathname: string): boolean {
  if (pathname === "/" || pathname === "/team" || pathname.startsWith("/comms")) return true;
  if (role === "super_admin") return true;
  if (role === "manager") {
    return (
      pathname.startsWith("/brandboost") ||
      pathname.startsWith("/webcraft") ||
      pathname.startsWith("/tapserve") ||
      pathname.startsWith("/billing") ||
      pathname.startsWith("/inbox")
    );
  }
  if (role === "account_manager") {
    return pathname.startsWith("/finance") || pathname.startsWith("/billing");
  }
  if (role === "media") {
    return pathname.startsWith("/brandboost") || pathname.startsWith("/team");
  }
  return false;
}
