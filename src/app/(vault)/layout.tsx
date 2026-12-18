import React from "react";
import { redirect } from "next/navigation";
import { VaultProvider } from "@/components/VaultProvider";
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

  return <VaultProvider>{children}</VaultProvider>;
}
