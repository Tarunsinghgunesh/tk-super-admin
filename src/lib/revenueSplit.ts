import type { TeamMember, VerticalType } from "@/types/vault";

export interface SplitAllocation {
  memberName: TeamMember;
  roleLabel: string;
  percentage: number;
  amount: number;
}

export interface RevenueSplitBreakdown {
  vertical: VerticalType;
  grossAmount: number;
  agencyFundPercentage: number;
  agencyFundAmount: number;
  memberAllocations: SplitAllocation[];
}

/**
 * STRICTLY CONFIDENTIAL INTERNAL AGENCY SPLIT CALCULATOR.
 * NEVER expose percentages or payout breakdowns on public tkwebsolutions.in routes.
 *
 * Rules:
 * - Agency-First Settlement: 100% of client payments are received by TK Web Solutions first;
 *   20% is retained in Agency Fund before internal payouts/salaries are transferred.
 * - BrandBoost: 20% Agency Fund, 40% Anirudh Singh, 20% Krishna Lodhi, 20% Prince
 * - WebCraft: 20% Agency Fund, 80% Tarun Singh
 * - TapServe: 20% Agency Fund, 16% each across all 5 members (Tarun, Krishna, Dinesh, Anirudh, Prince)
 */
export function calculateInternalRevenueSplit(
  vertical: VerticalType,
  grossAmount: number
): RevenueSplitBreakdown {
  const cleanGross = Math.max(0, Number(grossAmount || 0));
  const agencyFundAmount = Math.round(cleanGross * 0.2);

  if (vertical === "webcraft") {
    return {
      vertical,
      grossAmount: cleanGross,
      agencyFundPercentage: 20,
      agencyFundAmount,
      memberAllocations: [
        {
          memberName: "Tarun Singh",
          roleLabel: "Founder & Architect",
          percentage: 80,
          amount: Math.max(0, cleanGross - agencyFundAmount),
        },
      ],
    };
  }

  if (vertical === "brandboost") {
    const anirudh = Math.round(cleanGross * 0.4);
    const krishna = Math.round(cleanGross * 0.2);
    const prince = Math.max(0, cleanGross - agencyFundAmount - anirudh - krishna);
    return {
      vertical,
      grossAmount: cleanGross,
      agencyFundPercentage: 20,
      agencyFundAmount,
      memberAllocations: [
        { memberName: "Anirudh Singh", roleLabel: "Media Head", percentage: 40, amount: anirudh },
        { memberName: "Krishna Lodhi", roleLabel: "Manager", percentage: 20, amount: krishna },
        { memberName: "Prince", roleLabel: "Media Team", percentage: 20, amount: prince },
      ],
    };
  }

  // TapServe: 16% each across all 5 members (total 80% + 20% Agency Fund = 100%)
  const perMember = Math.round(cleanGross * 0.16);
  const tarunRemainder = Math.max(0, cleanGross - agencyFundAmount - perMember * 4);
  return {
    vertical,
    grossAmount: cleanGross,
    agencyFundPercentage: 20,
    agencyFundAmount,
    memberAllocations: [
      { memberName: "Tarun Singh", roleLabel: "Founder", percentage: 16, amount: tarunRemainder },
      { memberName: "Krishna Lodhi", roleLabel: "Manager", percentage: 16, amount: perMember },
      { memberName: "Dinesh Suman", roleLabel: "Account Manager", percentage: 16, amount: perMember },
      { memberName: "Anirudh Singh", roleLabel: "Media Head", percentage: 16, amount: perMember },
      { memberName: "Prince", roleLabel: "Media Team", percentage: 16, amount: perMember },
    ],
  };
}
