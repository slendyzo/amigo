import ProjectGroup from "@/components/project-group";

export const metadata = { robots: { index: false, follow: false } };

export default function SharedProjectPage() {
  return <main className="mx-auto max-w-2xl px-4 py-8 md:py-12"><ProjectGroup /></main>;
}
