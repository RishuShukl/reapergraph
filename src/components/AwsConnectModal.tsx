"use client";

import { useState } from "react";
import { KeyRound, Lock, ShieldAlert, X } from "lucide-react";

interface AwsConnectModalProps {
  isOpen: boolean;
  isConnected: boolean;
  onClose: () => void;
  onConnect: (payload: {
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
    regions: string[];
  }) => Promise<void>;
  onDisconnect: () => Promise<void>;
}

const COMMON_REGIONS = [
  "us-east-1",
  "us-west-2",
  "ap-south-1",
  "eu-west-1",
  "eu-central-1",
  "ap-southeast-1",
];

export function AwsConnectModal({
  isOpen,
  isConnected,
  onClose,
  onConnect,
  onDisconnect,
}: AwsConnectModalProps) {
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [selectedRegions, setSelectedRegions] = useState<string[]>(["us-east-1", "ap-south-1"]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const toggleRegion = (region: string) => {
    setSelectedRegions((prev) =>
      prev.includes(region) ? prev.filter((r) => r !== region) : [...prev, region]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (selectedRegions.length === 0) {
      setError("Select at least one AWS region to scan.");
      return;
    }
    setLoading(true);
    try {
      await onConnect({
        accessKeyId,
        secretAccessKey,
        sessionToken: sessionToken.trim() || undefined,
        regions: selectedRegions,
      });
      setAccessKeyId("");
      setSecretAccessKey("");
      setSessionToken("");
      onClose();
    } catch (err) {
      setError((err as Error).message || "Failed to connect to AWS");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-amber-500/15 p-2 text-amber-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Connect Live AWS Account
              </h2>
              <p className="text-xs text-slate-400">
                Session-only RAM storage — never logged or written to disk
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="flex items-start gap-2.5 rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-200">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            <span>
              Missing IAM permissions (<code>AccessDeniedException</code>) are handled gracefully per
              service without aborting the scan. You can also configure <code>.env</code> keys.
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              AWS Access Key ID
            </label>
            <input
              type="text"
              required
              autoComplete="off"
              placeholder="AKIA... or ASIA..."
              value={accessKeyId}
              onChange={(e) => setAccessKeyId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              AWS Secret Access Key
            </label>
            <input
              type="password"
              required
              autoComplete="off"
              placeholder="••••••••••••••••••••••••••••••••"
              value={secretAccessKey}
              onChange={(e) => setSecretAccessKey(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              AWS Session Token <span className="text-slate-500">(optional, for STS/SSO)</span>
            </label>
            <input
              type="password"
              autoComplete="off"
              placeholder="FwoGZXIvYXdzE..."
              value={sessionToken}
              onChange={(e) => setSessionToken(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Target AWS Regions
            </label>
            <div className="flex flex-wrap gap-2">
              {COMMON_REGIONS.map((region) => {
                const active = selectedRegions.includes(region);
                return (
                  <button
                    key={region}
                    type="button"
                    onClick={() => toggleRegion(region)}
                    className={`rounded-md border px-2.5 py-1 font-mono text-xs transition ${
                      active
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-600"
                    }`}
                  >
                    {region}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-800 pt-4">
            {isConnected ? (
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  await onDisconnect();
                  setLoading(false);
                  onClose();
                }}
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                Disconnect & Return to Sandbox
              </button>
            ) : (
              <span className="text-xs text-slate-500">Read + optional Reap permissions</span>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {loading ? "Authenticating & Scanning..." : "Connect & Scan Account"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
