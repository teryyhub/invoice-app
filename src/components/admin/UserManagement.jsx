// src/components/admin/UserManagement.jsx
// Admin-only invite guidance (checks server-verified `isAdmin`, never user-writable `user_metadata.role`).
import { ShieldAlert, Info } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";

export default function UserManagement() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;

  return (
    <div className="rounded-xl border border-border bg-muted/30 p-4 flex items-start gap-3 text-xs">
      <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
      <div className="space-y-1 text-muted-foreground leading-relaxed">
        <p className="font-bold text-foreground flex items-center gap-1.5">
          <ShieldAlert className="h-3.5 w-3.5 text-primary" /> Secure User Invitations
        </p>
        <p>
          For security, user role assignment and invitations must be triggered from your Supabase Dashboard
          (<em>Authentication → Users → Invite User</em>) or a service-role Edge Function calling{" "}
          <code className="font-mono text-foreground">auth.admin.inviteUserByEmail()</code>. Client-side{" "}
          <code className="font-mono text-foreground">user_metadata.role</code> checks have been removed.
        </p>
      </div>
    </div>
  );
}
