import type { Metadata } from "next";
import { verifyUpiLinkToken } from "@/lib/upiLinkToken";
import { PublicUpiPayClient } from "@/components/PublicUpiPayClient";

export const metadata: Metadata = {
  title: "Official UPI Payment Link | TK Web Solutions",
  robots: { index: false, follow: false, nocache: true },
};

export default async function PublicUpiPayPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const payload = verifyUpiLinkToken(params.token || "");

  if (!payload) {
    return (
      <div className="min-h-screen bg-[#FFF5F7] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-white border border-[#FBCFE8] p-7 text-center shadow-lg">
          <p className="text-xs font-bold uppercase tracking-widest text-[#D90429]">
            TK Web Solutions
          </p>
          <h1 className="text-xl font-black text-[#6E142C] mt-2">
            Payment Link Expired or Invalid
          </h1>
          <p className="text-sm text-[#5E4A51] mt-2">
            Please request a fresh official UPI link from TK Web Solutions on WhatsApp (+91 90793 68240).
          </p>
        </div>
      </div>
    );
  }

  return (
    <PublicUpiPayClient
      clientName={payload.client_name}
      serviceLabel={payload.service_label}
      referenceNo={payload.reference_no}
      amount={payload.amount}
      vpa={payload.vpa}
      upiUri={payload.upi_uri}
      preparedBy={payload.prepared_by}
    />
  );
}
