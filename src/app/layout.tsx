import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ReaperGraph — AWS Orphaned Resource Lineage & Safe Garbage Collector",
  description:
    "Discover orphaned AWS resources, reconstruct CloudTrail & tag lineage, verify blast radius, and execute dependency-ordered safe cleanup.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
