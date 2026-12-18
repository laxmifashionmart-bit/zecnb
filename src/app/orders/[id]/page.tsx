import { Journal } from "@/components/journal";
export default async function Order({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Journal id={(await params).id} />;
}
