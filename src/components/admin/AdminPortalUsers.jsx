// src/components/admin/AdminPortalUsers.jsx
// Strictly admin-gated management for Customer Portal accounts (server RPC backed).
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Power, Loader2, Users } from "lucide-react";
import { CustomerPortalUser } from "@/api/customerPortalUsers";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export default function AdminPortalUsers() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [label, setLabel] = useState("");

  const { data: users = [], isLoading, isError, error } = useQuery({
    queryKey: ["portal-users"],
    queryFn: () => CustomerPortalUser.list(),
    enabled: isAdmin,
  });

  const createMutation = useMutation({
    mutationFn: () => CustomerPortalUser.create({ login_id: loginId, password, label }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-users"] });
      setLoginId("");
      setPassword("");
      setLabel("");
      toast.success("Portal account created.");
    },
    onError: (err) => toast.error(err?.message || "Failed to create portal account."),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, active }) => CustomerPortalUser.setActive(id, active),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal-users"] }),
    onError: (err) => toast.error(err?.message || "Failed to update account."),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => CustomerPortalUser.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-users"] });
      toast.success("Portal account deleted.");
    },
    onError: (err) => toast.error(err?.message || "Failed to delete account."),
  });

  if (!isAdmin) return null;

  return (
    <div className="space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!loginId.trim() || password.length < 8) {
            toast.error("Login ID is required and password must be at least 8 characters.");
            return;
          }
          createMutation.mutate();
        }}
        className="grid grid-cols-1 sm:grid-cols-4 gap-3 rounded-xl border border-border bg-muted/30 p-4 items-end"
      >
        <div className="space-y-1">
          <Label htmlFor="pu-login">Login ID</Label>
          <Input id="pu-login" value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="store_01" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pu-label">Display Label</Label>
          <Input id="pu-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Main Branch" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pu-pass">Password (8+ chars)</Label>
          <Input id="pu-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" minLength={8} required />
        </div>
        <Button type="submit" disabled={createMutation.isPending}>
          {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Add Account
        </Button>
      </form>

      {isLoading ? (
        <p className="text-xs text-muted-foreground">Loading portal accounts…</p>
      ) : isError ? (
        <p className="text-xs text-destructive">{error?.message || "Failed to load portal accounts."}</p>
      ) : users.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          <Users className="h-6 w-6 mx-auto mb-2 opacity-50" />
          No customer portal accounts created yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <th className="py-2.5 px-4">Login ID</th>
                <th className="py-2.5 px-3">Label</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 px-4 font-mono font-semibold">{u.login_id}</td>
                  <td className="py-2.5 px-3 text-muted-foreground">{u.label || "—"}</td>
                  <td className="py-2.5 px-3">
                    <Badge variant={u.is_active ? "success" : "secondary"}>
                      {u.is_active ? "Active" : "Disabled"}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1">
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      title={u.is_active ? "Disable" : "Activate"}
                      onClick={() => toggleMutation.mutate({ id: u.id, active: !u.is_active })}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      title="Delete"
                      onClick={() => deleteMutation.mutate(u.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
