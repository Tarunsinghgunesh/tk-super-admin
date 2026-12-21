import React from "react";
import { redirect } from "next/navigation";
import { VaultProvider } from "@/components/VaultProvider";
import { checkEmailAccessNow } from "@/lib/accessControl";
import { getFounderSession } from "@/lib/auth";

export default async function VaultLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getFounderSession();
  if (!session) {
    redirect("/login");
  }

  const access = await checkEmailAccessNow(session.email);
  if (!access.allowed) {
    redirect("/login?blocked=1");
  }

  return (
    <VaultProvider
      initialSession={{
        email: session.email,
        name: session.name,
        role: session.role,
        designation: session.designation,
      }}
    >
      {children}
    </VaultProvider>
  );
}
