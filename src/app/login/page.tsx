import { redirect } from "next/navigation";
import { getSessionUser, isDemoAccountsEnabled } from "@/lib/auth";
import { LoginForm } from "@/components/LoginForm";

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) {
    redirect("/");
  }
  return <LoginForm demoEnabled={isDemoAccountsEnabled()} />;
}
