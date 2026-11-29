/** Reserve the console route for each track as it is implemented. */
import { EmptyState } from "@canopy/ui";
import { notFound } from "next/navigation";

const features = { callbacks: "Callbacks", compliance: "Compliance", documents: "Documents" } as const;

export default async function FeaturePage({ params }: PageProps<"/[feature]">) {
  const { feature } = await params;
  if (!Object.hasOwn(features, feature)) notFound();
  const name = features[feature as keyof typeof features];
  return <>
    <header className="page-header"><h1>{name}</h1></header>
    <EmptyState title={`${name} setup is pending`} />
  </>;
}
