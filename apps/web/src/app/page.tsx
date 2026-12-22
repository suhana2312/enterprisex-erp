'use client';

import React, { useState } from 'react';
import { AiAssistantPanel } from '../components/AiAssistantPanel';
import { apiFetch, AuthSession, ErpRole } from '../lib/api';

const ROLE_TABS: Record<ErpRole, string[]> = {
  procurement_officer: ['Procurement', 'Vendors', 'Executive'],
  warehouse_operator: ['Inventory', 'Procurement'],
  sales_user: ['Sales', 'Inventory'],
  finance_officer: ['Finance', 'Executive'],
  department_manager: ['Executive', 'Procurement', 'Sales', 'Finance'],
  erp_admin: ['Executive', 'Finance', 'Procurement', 'Inventory', 'Sales', 'Vendors'],
};

export default function EnterpriseXHome() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activeTab, setActiveTab] = useState<string>('Executive');
  const [email, setEmail] = useState('manager@enterprisex.local');
  const [password, setPassword] = useState('demo-manager-pass');
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const data = await apiFetch<AuthSession>('/auth/login', undefined, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(data);
      setActiveTab(ROLE_TABS[data.user.role][0]);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const allowedTabs = session ? ROLE_TABS[session.user.role] : [];
  const aiEnabled = process.env.NEXT_PUBLIC_AI_ENABLED !== 'false';

  return (
    <div className="mx-auto max-w-7xl p-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">EnterpriseX ERP</h1>
          <p className="text-sm text-slate-600">Integrated Finance, Procurement, Inventory &amp; Sales</p>
        </div>
        {session && (
          <div className="flex items-center gap-3 text-sm">
            <span className="rounded-full bg-slate-200 px-3 py-1 font-medium">
              {session.user.role} (Limit: ${session.user.approvalLimit.toLocaleString()})
            </span>
            <button
              type="button"
              onClick={() => setSession(null)}
              className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-100"
            >
              Sign Out
            </button>
          </div>
        )}
      </header>

      {!session ? (
        <main className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold">Sign in to EnterpriseX</h2>
          <form onSubmit={handleLogin} className="flex flex-col gap-3">
            <label className="text-sm">
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                required
              />
            </label>
            <label className="text-sm">
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                required
              />
            </label>
            {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
            <button type="submit" className="rounded-md bg-blue-600 py-2 text-sm font-medium text-white hover:bg-blue-700">
              Sign In
            </button>
          </form>
        </main>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <nav aria-label="ERP Modules" className="mb-4 flex flex-wrap gap-2">
              {allowedTabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                    activeTab === tab ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </nav>

            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">{activeTab} Dashboard</h2>
              <p className="mt-2 text-sm text-slate-600">
                Permission-aware {activeTab.toLowerCase()} workspace connected to Express REST API (`/api/v1`) and FastAPI analytics.
              </p>
            </section>
          </div>

          <div>
            <AiAssistantPanel token={session.accessToken} enabled={aiEnabled} />
          </div>
        </div>
      )}
    </div>
  );
}
