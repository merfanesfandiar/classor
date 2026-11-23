import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "کلاسور",
  description: "جزوه‌های تمیز و ساخت‌یافته، از دلِ کلاس درس.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body className="bg-background font-sans text-fg antialiased">
        {children}
      </body>
    </html>
  );
}
