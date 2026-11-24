import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { fa } from "@/i18n/fa";
import { DesignShowcase } from "./design-showcase";

export const metadata: Metadata = {
  title: `${fa.design.title} — ${fa.brand.name}`,
};

export default function DesignPage(): React.JSX.Element {
  if (process.env.NODE_ENV === "production") notFound();
  return <DesignShowcase />;
}
