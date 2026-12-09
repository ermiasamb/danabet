import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Danabet Control Center | Operations & RBAC",
  description: "Restricted internal administrative, finance, risk, and RBAC portal for Danabet.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
