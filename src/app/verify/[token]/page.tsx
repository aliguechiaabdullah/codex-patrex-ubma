import { QrVerifyClient } from "@/components/QrVerifyClient";

export default async function VerifyQrPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <QrVerifyClient token={token} />;
}
