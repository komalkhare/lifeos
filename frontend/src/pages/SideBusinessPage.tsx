import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Check,
  Copy,
  IndianRupee,
  ListChecks,
  Pencil,
  Plus,
  Rocket,
  Search,
  Target,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TiltCard } from '../components/TiltCard';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatLocalDateTime } from '../lib/time';

type SideTab = 'money' | 'leads' | 'scorecard' | 'roadmap' | 'scripts';

interface SideSummary {
  gross_revenue_inr: number;
  total_expenses_inr: number;
  net_profit_inr: number;
  month_revenue_inr: number;
  month_expenses_inr: number;
  month_net_inr: number;
  monthly_target_min_inr: number;
  monthly_target_max_inr: number;
  total_hours_spent: number;
  effective_inr_per_hour: number;
  pipeline_count: number;
  pipeline_value_inr: number;
  pipeline_by_status: Record<string, number>;
  monthly_series: Array<{ month: string; revenue: number; expenses: number }>;
  weekly_score: {
    week_start: string;
    prospects_researched: number;
    first_contacts: number;
    follow_ups: number;
    demos_done: number;
    build_sessions: number;
    proposals_sent: number;
  };
  checklist: Record<string, { completed: boolean; notes: string }>;
}

interface SideLead {
  id: string;
  business_name: string;
  contact_role: string;
  niche: string;
  source: string;
  contact_channel: string;
  problem_hypothesis: string;
  offer: string;
  package_name: string;
  estimated_value_inr: number;
  status: 'not_contacted' | 'contacted' | 'replied' | 'demo' | 'proposal' | 'won' | 'lost';
  next_action: string;
  follow_up_at?: string | null;
  notes: string;
}

interface SideMoneyEntry {
  id: string;
  entry_type: 'revenue' | 'expense';
  category: string;
  title: string;
  client_name: string;
  amount_inr: number;
  hours_spent: number;
  payment_stage: string;
  entry_date: string;
  notes: string;
}

const PACKAGES = [
  { name: 'Starter workflow', scope: 'One trigger, validation, sheet/CRM + handover', price: '₹3,000–₹5,000', defaultVal: 5000 },
  { name: 'Business automation', scope: '2–3 integrations, logs & error alerts', price: '₹5,000–₹12,000', defaultVal: 8000 },
  { name: 'Document assistant', scope: 'RAG Q&A, citations, human handoff', price: '₹7,000–₹15,000', defaultVal: 12000 },
  { name: 'Maintenance plan', scope: 'Monthly monitoring, support & small fixes', price: '₹1,000–₹3,000/mo', defaultVal: 1500 },
  { name: 'SaaS pilot', scope: 'Limited seats & one core workflow', price: '₹299–₹999/mo', defaultVal: 299 },
];

const WEEKLY_SCHEDULE = [
  { day: 'Monday', focus: 'Build / Code', split: '90m build + 30m test + 30m notes' },
  { day: 'Tuesday', focus: 'Customer Research', split: '45m prospect research + 45m outreach + 30m follow-up + 30m build' },
  { day: 'Wednesday', focus: 'Build / Integration', split: '90m implementation + 30m tests + 30m docs' },
  { day: 'Thursday', focus: 'Sales Conversations', split: '30m follow-up + 60m discovery/demo + 30m improve offer' },
  { day: 'Friday', focus: 'Quality & Delivery', split: '60m QA/security + 60m client work + 30m status update' },
  { day: 'Saturday', focus: 'Portfolio & Review', split: '60m demo/content + 45m pipeline review + 30m learning' },
  { day: 'Sunday', focus: 'Rest / Buffer', split: 'Keep as rest or urgent delivery only' },
];

const FIRST_7_DAYS = [
  { key: 'day_1', label: 'Day 1: Pick one niche (coaching/B2B service) & write one-sentence offer' },
  { key: 'day_2', label: 'Day 2: Find 10 businesses on Maps/LinkedIn with public contact & observation' },
  { key: 'day_3', label: 'Day 3: Draw enquiry workflow (form -> validate -> lead record -> alert -> task)' },
  { key: 'day_4', label: 'Day 4: Build v1 enquiry capture + database using Python/n8n' },
  { key: 'day_5', label: 'Day 5: Add duplicate checks, invalid-input handling, logs & error alert' },
  { key: 'day_6', label: 'Day 6: Record 2-min screen demo with fake data + create 1-page offer' },
  { key: 'day_7', label: 'Day 7: Send 5–10 personalized messages and request 1–2 discovery calls' },
];

const ROADMAP_12M = [
  { key: 'm_jan', month: 'Jan', title: 'Niche + Enquiry Capture Demo', milestone: 'Interview 5 owners · 30 prospects · 1 working demo' },
  { key: 'm_feb', month: 'Feb', title: 'Document FAQ Assistant w/ Citations', milestone: 'Show demo to 10 prospects · 2nd demo + feedback' },
  { key: 'm_mar', month: 'Mar', title: 'Invoice Extraction Prototype', milestone: 'Contact 20 prospects · 3 demos · 3 portfolio demos' },
  { key: 'm_apr', month: 'Apr', title: 'Website, Proposal & Pricing Polish', milestone: '15 personalized outreaches/week · First paid pilot' },
  { key: 'm_may', month: 'May', title: 'Deliver Fixed-Scope Pilot', milestone: '1–2 paid projects + client testimonial/referral' },
  { key: 'm_jun', month: 'Jun', title: 'Reusable Templates & Maintenance', milestone: 'First recurring monthly maintenance client' },
  { key: 'm_jul', month: 'Jul', title: 'Identify Repeated Paid Problem', milestone: 'Speak to 10 potential SaaS users before coding' },
  { key: 'm_aug', month: 'Aug', title: 'Build Narrow SaaS MVP (Multi-tenant)', milestone: 'Invite 3–5 design partners into private beta' },
  { key: 'm_sep', month: 'Sep', title: 'Reliability, Limits & Billing', milestone: 'Convert beta users -> first paid subscriptions' },
  { key: 'm_oct', month: 'Oct', title: 'Improve Top Service + 2nd Niche', milestone: 'Client introductions · repeatable delivery' },
  { key: 'm_nov', month: 'Nov', title: 'Reduce Setup Time & Docs', milestone: 'Focused outreach & referral campaign' },
  { key: 'm_dec', month: 'Dec', title: 'Annual Review & Scale', milestone: 'Target ₹10,000–₹30,000/month side revenue' },
];

const DISCOVERY_QUESTIONS = [
  'How do you currently handle this task from start to finish?',
  'How many enquiries or documents does your team handle in a normal week?',
  'Which part takes the most staff time or causes avoidable delays?',
  'What tools do you already use (Excel, email, CRM, website, WhatsApp Business)?',
  'What happens when a request is missed or data is entered incorrectly?',
  'Who approves a pilot, and what would make it worth paying for?',
  'Can you provide sanitized sample data or approve a safe demo dataset?',
];

const PROPOSAL_CHECKLIST = [
  { key: 'prop_1', label: 'Customer problem & measurable outcome stated clearly' },
  { key: 'prop_2', label: 'Exact features INCLUDED and EXCLUDED listed' },
  { key: 'prop_3', label: 'Timeline, dependencies & what customer must provide' },
  { key: 'prop_4', label: 'Data access, privacy, retention & deletion terms' },
  { key: 'prop_5', label: 'Third-party hosting & API cost limits clarified' },
  { key: 'prop_6', label: 'Acceptance test cases & support/change-request rate' },
  { key: 'prop_7', label: 'Payment stages confirmed (40% advance / 40% demo / 20% handover)' },
];

export const SideBusinessPage: React.FC = () => {
  const { preferences, refreshTasks, pushToast } = useApp();
  const tz = preferences?.timezone || 'Asia/Kolkata';

  const [tab, setTab] = useState<SideTab>('money');
  const [summary, setSummary] = useState<SideSummary | null>(null);
  const [leads, setLeads] = useState<SideLead[]>([]);
  const [entries, setEntries] = useState<SideMoneyEntry[]>([]);

  // Money form
  const [entryType, setEntryType] = useState<'revenue' | 'expense'>('revenue');
  const [mCategory, setMCategory] = useState('pilot_advance');
  const [mTitle, setMTitle] = useState('');
  const [mClient, setMClient] = useState('');
  const [mAmount, setMAmount] = useState(3000);
  const [mHours, setMHours] = useState(4);
  const [mStage, setMStage] = useState('40_advance');
  const [pilotTotal, setPilotTotal] = useState(7000);

  // Lead form
  const [bName, setBName] = useState('');
  const [cRole, setCRole] = useState('Owner / Centre Manager');
  const [niche, setNiche] = useState('Coaching');
  const [source, setSource] = useState('Google Maps');
  const [pkg, setPkg] = useState('Starter workflow');
  const [estVal, setEstVal] = useState(5000);
  const [probHyp, setProbHyp] = useState('');
  const [nextAct, setNextAct] = useState('Send personalized demo');
  const [followLocal, setFollowLocal] = useState('');

  // Lead filter + inline edit
  const [leadQuery, setLeadQuery] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<'all' | SideLead['status']>('all');
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [editLeadForm, setEditLeadForm] = useState<{
    business_name: string;
    contact_role: string;
    niche: string;
    estimated_value_inr: number;
    next_action: string;
    problem_hypothesis: string;
  }>({
    business_name: '',
    contact_role: '',
    niche: 'Coaching',
    estimated_value_inr: 5000,
    next_action: '',
    problem_hypothesis: '',
  });

  // Script placeholders
  const [yourName, setYourName] = useState('Komal');
  const [targetName, setTargetName] = useState('Sir/Ma\'am');
  const [targetBiz, setTargetBiz] = useState('ABC Coaching Centre');
  const [targetObs, setTargetObs] = useState('students ask repeated batch & fee questions on your page');
  const [targetWorkflow, setTargetWorkflow] = useState('enquiry capture & follow-ups');

  const loadAll = useCallback(async () => {
    try {
      const [s, l, m] = await Promise.all([
        api.get<SideSummary>('/side-business/summary'),
        api.get<SideLead[]>('/side-business/leads'),
        api.get<SideMoneyEntry[]>('/side-business/money'),
      ]);
      setSummary(s);
      setLeads(l);
      setEntries(m);
    } catch (err) {
      pushToast({ title: 'Load Error', body: err instanceof Error ? err.message : 'Failed to load side business data', type: 'error' });
    }
  }, [pushToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim()) return;
    try {
      await api.post('/side-business/money', {
        entry_type: entryType,
        category: mCategory,
        title: mTitle.trim(),
        client_name: mClient.trim(),
        amount_inr: Number(mAmount) || 0,
        hours_spent: Number(mHours) || 0,
        payment_stage: mStage,
      });
      setMTitle('');
      setMClient('');
      await loadAll();
      pushToast({
        title: entryType === 'revenue' ? 'Extra Income Logged!' : 'Expense Logged',
        body: `₹${Number(mAmount).toLocaleString('en-IN')} recorded.`,
        type: 'success',
      });
    } catch (err) {
      pushToast({ title: 'Error', body: err instanceof Error ? err.message : 'Failed', type: 'error' });
    }
  };

  const handleDeleteMoney = async (id: string) => {
    await api.delete(`/side-business/money/${id}`);
    await loadAll();
  };

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bName.trim()) return;
    try {
      await api.post('/side-business/leads', {
        business_name: bName.trim(),
        contact_role: cRole.trim(),
        niche,
        source,
        package_name: pkg,
        estimated_value_inr: Number(estVal) || 5000,
        problem_hypothesis: probHyp.trim(),
        offer: pkg,
        next_action: nextAct.trim(),
        follow_up_at: followLocal ? `${followLocal}:00` : null,
      });
      setBName('');
      setProbHyp('');
      setFollowLocal('');
      await Promise.all([loadAll(), refreshTasks()]);
      pushToast({
        title: 'Prospect Added',
        body: followLocal ? 'Saved lead & scheduled follow-up reminder task!' : 'Saved lead to pipeline.',
        type: 'success',
      });
    } catch (err) {
      pushToast({ title: 'Error', body: err instanceof Error ? err.message : 'Failed to save lead', type: 'error' });
    }
  };

  const handleLeadStatus = async (id: string, status: SideLead['status']) => {
    await api.patch(`/side-business/leads/${id}`, { status });
    await loadAll();
  };

  const handleDeleteLead = async (id: string) => {
    await api.delete(`/side-business/leads/${id}`);
    await loadAll();
  };

  const startEditLead = (lead: SideLead) => {
    setEditingLeadId(lead.id);
    setEditLeadForm({
      business_name: lead.business_name,
      contact_role: lead.contact_role,
      niche: lead.niche,
      estimated_value_inr: lead.estimated_value_inr,
      next_action: lead.next_action,
      problem_hypothesis: lead.problem_hypothesis,
    });
  };

  const handleSaveEditLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLeadId || !editLeadForm.business_name.trim()) return;
    await api.patch(`/side-business/leads/${editingLeadId}`, {
      ...editLeadForm,
      business_name: editLeadForm.business_name.trim(),
      estimated_value_inr: Number(editLeadForm.estimated_value_inr) || 0,
    });
    setEditingLeadId(null);
    await loadAll();
    pushToast({ title: 'Lead Updated', body: 'Saved prospect details.', type: 'success' });
  };

  const filteredLeads = useMemo(() => {
    const q = leadQuery.trim().toLowerCase();
    return leads.filter((l) => {
      if (leadStatusFilter !== 'all' && l.status !== leadStatusFilter) return false;
      if (!q) return true;
      return (
        l.business_name.toLowerCase().includes(q) ||
        l.niche.toLowerCase().includes(q) ||
        l.next_action.toLowerCase().includes(q) ||
        l.problem_hypothesis.toLowerCase().includes(q)
      );
    });
  }, [leads, leadQuery, leadStatusFilter]);

  const adjustScore = async (field: keyof SideSummary['weekly_score'], delta: number) => {
    if (!summary) return;
    const current = Number(summary.weekly_score[field] || 0);
    const nextVal = Math.max(0, current + delta);
    await api.patch('/side-business/weekly-score', { [field]: nextVal });
    await loadAll();
  };

  const toggleChecklist = async (itemKey: string, currentVal: boolean) => {
    await api.post('/side-business/checklist', { item_key: itemKey, completed: !currentVal });
    await loadAll();
  };

  const copyScript = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ title: 'Copied!', body: `${label} copied to clipboard.`, type: 'success' });
    } catch {
      pushToast({ title: 'Copy Notice', body: 'Select and copy the script text manually.', type: 'info' });
    }
  };

  const monthRev = summary?.month_revenue_inr ?? 0;
  const targetMin = summary?.monthly_target_min_inr ?? 10000;
  const targetMax = summary?.monthly_target_max_inr ?? 30000;
  const targetPct = Math.min(100, Math.round((monthRev / targetMin) * 100));

  const script1 = `Subject: A small idea to reduce repeated ${targetWorkflow} at ${targetBiz}\n\nHi ${targetName}, I noticed that ${targetObs}. I build practical AI and workflow automations for small businesses. I had an idea for ${targetWorkflow}, such as organizing incoming enquiries and creating follow-up tasks. Would a 10–15 minute conversation be useful to understand how you handle this today? I can show a small demo using sample data.\n\nRegards,\n${yourName}`;
  const script2 = `Hi ${targetName}, just following up on my note about ${targetWorkflow} at ${targetBiz}. If this is a priority, I can show a short example using sample data. If not, no problem—please let me know and I won't keep following up.`;
  const script3 = `Thanks for explaining your process at ${targetBiz}. My understanding is: [problem], currently handled by [current method]. I propose a small fixed-scope pilot for ${targetWorkflow} that keeps a human approval step and measures [success metric]. The estimated fee is ₹${pilotTotal.toLocaleString('en-IN')} (40% advance: ₹${Math.round(pilotTotal * 0.4).toLocaleString('en-IN')}, 40% demo: ₹${Math.round(pilotTotal * 0.4).toLocaleString('en-IN')}, 20% handover: ₹${Math.round(pilotTotal * 0.2).toLocaleString('en-IN')}), excluding any third-party API/hosting usage. I will confirm scope, timeline, data access, and acceptance criteria in writing before starting.`;

  return (
    <div className="row-stack" style={{ gap: 18 }}>
      {/* Hero Banner */}
      <div className="hero-card">
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: 14 }}>
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent-hover)', letterSpacing: '0.07em', textTransform: 'uppercase' }}>
              Extra Money & 2027 AI Side-Business OS
            </div>
            <h2 className="editorial-title" style={{ margin: '4px 0', fontSize: 28 }}>
              Extra Income &{' '}
              <span className="brand-gradient-text">
                Client Acquisition Studio
              </span>
            </h2>
            <div className="muted">
              Track side revenue, expenses & profit (₹), manage local AI automation leads, weekly scorecard, and playbook scripts.
            </div>
          </div>

          <div style={{ minWidth: 250 }}>
            <div className="flex-between" style={{ fontSize: 12.5, marginBottom: 6 }}>
              <span>This Month vs ₹{targetMin.toLocaleString('en-IN')} Goal</span>
              <strong className="mono-num">₹{monthRev.toLocaleString('en-IN')} ({targetPct}%)</strong>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${targetPct}%` }} />
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
              Stretch target: ₹{targetMin.toLocaleString('en-IN')}–₹{targetMax.toLocaleString('en-IN')}/month
            </div>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex-wrap" style={{ marginTop: 16 }}>
          {([
            ['money', 'Extra Money & Ledger', IndianRupee],
            ['leads', `Client Leads (${leads.length})`, Users],
            ['scorecard', 'Weekly Scorecard', Target],
            ['roadmap', '7-Day & 12-Month Plan', Rocket],
            ['scripts', 'Scripts & Proposals', ListChecks],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              className={`btn btn-sm ${tab === id ? 'btn-primary' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Top 4 KPI Bento Tiles */}
      <div className="grid-4">
        <TiltCard className="stat-card" intensity={8}>
          <div>
            <div className="stat-value" style={{ color: 'var(--success)' }}>
              ₹{(summary?.gross_revenue_inr ?? 0).toLocaleString('en-IN')}
            </div>
            <div className="stat-label">Total Extra Revenue</div>
          </div>
          <div className="stat-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
            <IndianRupee size={19} />
          </div>
        </TiltCard>

        <TiltCard className="stat-card" intensity={8}>
          <div>
            <div className="stat-value" style={{ color: (summary?.net_profit_inr ?? 0) >= 0 ? 'var(--accent-hover)' : 'var(--danger)' }}>
              ₹{(summary?.net_profit_inr ?? 0).toLocaleString('en-IN')}
            </div>
            <div className="stat-label">Net Profit (Rev − Exp: ₹{(summary?.total_expenses_inr ?? 0).toLocaleString('en-IN')})</div>
          </div>
          <div className="stat-icon" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>
            <TrendingUp size={19} />
          </div>
        </TiltCard>

        <TiltCard className="stat-card" intensity={8}>
          <div>
            <div className="stat-value">₹{(summary?.pipeline_value_inr ?? 0).toLocaleString('en-IN')}</div>
            <div className="stat-label">Active Pipeline ({summary?.pipeline_count ?? 0} leads)</div>
          </div>
          <div className="stat-icon" style={{ background: 'var(--info-soft)', color: 'var(--info)' }}>
            <Briefcase size={19} />
          </div>
        </TiltCard>

        <TiltCard className="stat-card" intensity={8}>
          <div>
            <div className="stat-value">₹{summary?.effective_inr_per_hour ?? 0}/hr</div>
            <div className="stat-label">{summary?.total_hours_spent ?? 0} hrs logged</div>
          </div>
          <div className="stat-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
            <Target size={19} />
          </div>
        </TiltCard>
      </div>

      {/* TAB 1: EXTRA MONEY & LEDGER */}
      {tab === 'money' && (
        <div className="row-stack" style={{ gap: 16 }}>
          <div className="grid-2">
            <form onSubmit={handleAddMoney} className="card row-stack">
              <div className="card-header" style={{ marginBottom: 4 }}>
                <h3 className="card-title"><Plus size={16} /> Log Extra Money / Expense</h3>
              </div>

              <div className="grid-2">
                <div>
                  <label className="field-label">Type</label>
                  <select className="select" value={entryType} onChange={(e) => setEntryType(e.target.value as 'revenue' | 'expense')}>
                    <option value="revenue">Extra Income (Revenue)</option>
                    <option value="expense">Business Expense (API/Hosting/Tools)</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Payment Stage / Category</label>
                  <select className="select" value={mStage} onChange={(e) => { setMStage(e.target.value); setMCategory(e.target.value); }}>
                    <option value="40_advance">40% Pilot Advance</option>
                    <option value="40_demo">40% Working Demo</option>
                    <option value="20_handover">20% Handover</option>
                    <option value="recurring">Monthly Maintenance / SaaS</option>
                    <option value="one_time">One-Time / Other</option>
                  </select>
                </div>
              </div>

              <div className="grid-2">
                <div>
                  <label className="field-label">Title / Description *</label>
                  <input className="input" value={mTitle} onChange={(e) => setMTitle(e.target.value)} placeholder="e.g., Coaching Enquiry Pilot Advance" required />
                </div>
                <div>
                  <label className="field-label">Client / Vendor</label>
                  <input className="input" value={mClient} onChange={(e) => setMClient(e.target.value)} placeholder="e.g., ABC Coaching Centre" />
                </div>
              </div>

              <div className="grid-2">
                <div>
                  <label className="field-label">Amount (₹ INR) *</label>
                  <input type="number" className="input" min={1} value={mAmount} onChange={(e) => setMAmount(Number(e.target.value))} required />
                </div>
                <div>
                  <label className="field-label">Hours Spent</label>
                  <input type="number" className="input" min={0} value={mHours} onChange={(e) => setMHours(Number(e.target.value))} />
                </div>
              </div>

              <button type="submit" className="btn btn-primary">
                <Plus size={15} /> Save {entryType === 'revenue' ? 'Extra Income' : 'Expense'}
              </button>
            </form>

            {/* 6-Month Chart + 40/40/20 Pilot Splitter */}
            <div className="row-stack" style={{ gap: 16 }}>
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">6-Month Revenue vs Expenses (₹)</h3>
                </div>
                <div style={{ width: '100%', height: 185 }}>
                  <ResponsiveContainer>
                    <BarChart data={summary?.monthly_series || []}>
                      <XAxis dataKey="month" stroke="#988f85" fontSize={12} />
                      <YAxis stroke="#988f85" fontSize={12} />
                      <Tooltip />
                      <Bar dataKey="revenue" name="Revenue (₹)" fill="#3f7d64" radius={[5, 5, 0, 0]} />
                      <Bar dataKey="expenses" name="Expenses (₹)" fill="#e60023" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="card">
                <div className="card-header" style={{ marginBottom: 8 }}>
                  <h3 className="card-title">40 / 40 / 20 Pilot Payment Calculator</h3>
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                  <label className="muted" style={{ whiteSpace: 'nowrap' }}>Pilot Deal (₹):</label>
                  <input type="number" className="input" value={pilotTotal} onChange={(e) => setPilotTotal(Number(e.target.value) || 0)} />
                </div>
                <div className="grid-3">
                  <div style={{ padding: 10, borderRadius: 12, background: 'var(--bg-elevated)' }}>
                    <div className="muted">40% Advance</div>
                    <strong className="mono-num">₹{Math.round(pilotTotal * 0.4).toLocaleString('en-IN')}</strong>
                  </div>
                  <div style={{ padding: 10, borderRadius: 12, background: 'var(--bg-elevated)' }}>
                    <div className="muted">40% Demo</div>
                    <strong className="mono-num">₹{Math.round(pilotTotal * 0.4).toLocaleString('en-IN')}</strong>
                  </div>
                  <div style={{ padding: 10, borderRadius: 12, background: 'var(--bg-elevated)' }}>
                    <div className="muted">20% Handover</div>
                    <strong className="mono-num">₹{Math.round(pilotTotal * 0.2).toLocaleString('en-IN')}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Money Ledger ({entries.length} entries)</h3>
            </div>
            {entries.length === 0 ? (
              <div className="empty-state">No revenue or expenses logged yet. Log your first pilot or starting budget above!</div>
            ) : (
              <div className="row-stack">
                {entries.map((e) => (
                  <div key={e.id} className="task-row">
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>
                        {e.title} {e.client_name ? `— ${e.client_name}` : ''}
                      </div>
                      <div className="task-meta">
                        <span className={`badge ${e.entry_type === 'revenue' ? 'badge-completed' : 'badge-overdue'}`}>
                          {e.entry_type === 'revenue' ? '+ Revenue' : '− Expense'}
                        </span>
                        <span>{e.entry_date}</span>
                        <span>{e.payment_stage.replace('_', ' ')}</span>
                        {e.hours_spent > 0 && <span>{e.hours_spent}h</span>}
                      </div>
                    </div>
                    <div className="flex-wrap">
                      <strong className="mono-num" style={{ fontSize: 15, color: e.entry_type === 'revenue' ? 'var(--success)' : 'var(--danger)' }}>
                        {e.entry_type === 'revenue' ? '+' : '−'}₹{e.amount_inr.toLocaleString('en-IN')}
                      </strong>
                      <button className="btn btn-sm btn-danger" onClick={() => handleDeleteMoney(e.id)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CLIENT & LEAD CRM */}
      {tab === 'leads' && (
        <div className="row-stack" style={{ gap: 16 }}>
          <form onSubmit={handleAddLead} className="card row-stack">
            <div className="card-header" style={{ marginBottom: 4 }}>
              <h3 className="card-title"><Plus size={16} /> Add Client Prospect / Lead</h3>
            </div>

            <div className="grid-4">
              <input className="input" placeholder="Business Name *" value={bName} onChange={(e) => setBName(e.target.value)} required />
              <input className="input" placeholder="Contact Role (Owner)" value={cRole} onChange={(e) => setCRole(e.target.value)} />
              <select className="select" value={niche} onChange={(e) => setNiche(e.target.value)}>
                <option value="Coaching">Coaching Institute</option>
                <option value="Real Estate">Real Estate Agency</option>
                <option value="Manufacturer/Distributor">Manufacturer / Distributor</option>
                <option value="Accountant/Bookkeeper">Accountant / Bookkeeper</option>
                <option value="Software/Service Firm">Small Software / Service Firm</option>
                <option value="Other">Other</option>
              </select>
              <select className="select" value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="Google Maps">Google Maps</option>
                <option value="LinkedIn">LinkedIn</option>
                <option value="Instagram">Instagram</option>
                <option value="Local Network">Local Network</option>
                <option value="Upwork/Fiverr">Upwork / Fiverr</option>
              </select>
            </div>

            <div className="grid-4">
              <select
                className="select"
                value={pkg}
                onChange={(e) => {
                  const p = PACKAGES.find((x) => x.name === e.target.value);
                  setPkg(e.target.value);
                  if (p) setEstVal(p.defaultVal);
                }}
              >
                {PACKAGES.map((p) => (
                  <option key={p.name} value={p.name}>{p.name} ({p.price})</option>
                ))}
              </select>
              <input type="number" className="input" placeholder="Estimated ₹" value={estVal} onChange={(e) => setEstVal(Number(e.target.value))} />
              <input className="input" placeholder="Next Action" value={nextAct} onChange={(e) => setNextAct(e.target.value)} />
              <input type="datetime-local" className="input" value={followLocal} onChange={(e) => setFollowLocal(e.target.value)} title="Auto-creates a follow-up reminder task" />
            </div>

            <input
              className="input"
              placeholder="Problem hypothesis (e.g., repeated batch/fee enquiries, missed follow-ups)"
              value={probHyp}
              onChange={(e) => setProbHyp(e.target.value)}
            />

            <div>
              <button type="submit" className="btn btn-primary">Save Lead & Schedule Reminder</button>
            </div>
          </form>

          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <h3 className="card-title">Prospect Pipeline ({filteredLeads.length}/{leads.length})</h3>
              <div className="flex-wrap">
                <div style={{ position: 'relative' }}>
                  <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 28, width: 195, paddingTop: 6, paddingBottom: 6 }}
                    placeholder="Search prospect or niche..."
                    value={leadQuery}
                    onChange={(e) => setLeadQuery(e.target.value)}
                  />
                </div>
                <select
                  className="select"
                  style={{ width: 145, padding: '6px 10px' }}
                  value={leadStatusFilter}
                  onChange={(e) => setLeadStatusFilter(e.target.value as 'all' | SideLead['status'])}
                >
                  <option value="all">All Statuses</option>
                  <option value="not_contacted">Not contacted</option>
                  <option value="contacted">Contacted</option>
                  <option value="replied">Replied</option>
                  <option value="demo">Demo</option>
                  <option value="proposal">Proposal</option>
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                </select>
              </div>
            </div>
            {filteredLeads.length === 0 ? (
              <div className="empty-state">
                {leads.length === 0
                  ? 'No prospects added yet. Start with 10 businesses from Google Maps or LinkedIn!'
                  : 'No leads match your current filter.'}
              </div>
            ) : (
              <div className="row-stack">
                {filteredLeads.map((l) => (
                  <div key={l.id} className="task-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    {editingLeadId === l.id ? (
                      <form onSubmit={handleSaveEditLead} className="row-stack" style={{ gap: 8 }}>
                        <div className="grid-4">
                          <input
                            className="input"
                            value={editLeadForm.business_name}
                            onChange={(e) => setEditLeadForm({ ...editLeadForm, business_name: e.target.value })}
                            placeholder="Business Name"
                            required
                          />
                          <input
                            className="input"
                            value={editLeadForm.contact_role}
                            onChange={(e) => setEditLeadForm({ ...editLeadForm, contact_role: e.target.value })}
                            placeholder="Contact Role"
                          />
                          <input
                            type="number"
                            className="input"
                            value={editLeadForm.estimated_value_inr}
                            onChange={(e) => setEditLeadForm({ ...editLeadForm, estimated_value_inr: Number(e.target.value) })}
                            placeholder="Estimated ₹"
                          />
                          <input
                            className="input"
                            value={editLeadForm.next_action}
                            onChange={(e) => setEditLeadForm({ ...editLeadForm, next_action: e.target.value })}
                            placeholder="Next Action"
                          />
                        </div>
                        <input
                          className="input"
                          value={editLeadForm.problem_hypothesis}
                          onChange={(e) => setEditLeadForm({ ...editLeadForm, problem_hypothesis: e.target.value })}
                          placeholder="Problem hypothesis"
                        />
                        <div className="flex-wrap">
                          <button type="submit" className="btn btn-xs btn-primary">Save Changes</button>
                          <button type="button" className="btn btn-xs" onClick={() => setEditingLeadId(null)}>
                            <X size={12} /> Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>
                            {l.business_name} <span className="muted">({l.contact_role})</span>
                          </div>
                          <div className="task-meta">
                            <span className="badge badge-medium">{l.niche}</span>
                            <span className="badge badge-low">{l.source}</span>
                            <span className="mono-num">₹{l.estimated_value_inr.toLocaleString('en-IN')}</span>
                            {l.next_action && <span>Next: {l.next_action}</span>}
                            {l.follow_up_at && <span>Follow-up: {formatLocalDateTime(l.follow_up_at, tz)}</span>}
                          </div>
                          {l.problem_hypothesis && <div className="muted" style={{ marginTop: 4 }}>{l.problem_hypothesis}</div>}
                        </div>
                        <div className="flex-wrap">
                          <select
                            className="select"
                            style={{ width: 145, padding: '5px 10px' }}
                            value={l.status}
                            onChange={(e) => handleLeadStatus(l.id, e.target.value as SideLead['status'])}
                          >
                            <option value="not_contacted">Not contacted</option>
                            <option value="contacted">Contacted</option>
                            <option value="replied">Replied</option>
                            <option value="demo">Demo</option>
                            <option value="proposal">Proposal</option>
                            <option value="won">Won</option>
                            <option value="lost">Lost</option>
                          </select>
                          <button type="button" className="btn btn-sm" onClick={() => startEditLead(l)} title="Edit Lead">
                            <Pencil size={13} />
                          </button>
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => handleDeleteLead(l.id)} title="Delete Lead">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WEEKLY SCORECARD & 2-3 HR SCHEDULE */}
      {tab === 'scorecard' && (
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Weekly Scorecard (Week of {summary?.weekly_score.week_start || 'Current'})</h3>
            </div>
            <div className="row-stack">
              {([
                ['prospects_researched', 'New Researched Prospects', '15–20'],
                ['first_contacts', 'Personalized First Contacts', '10–15'],
                ['follow_ups', 'Follow-ups Sent', '5–10'],
                ['demos_done', 'Discovery Calls / Demos', '1–3'],
                ['build_sessions', 'Build / Test Sessions', '3–4'],
                ['proposals_sent', 'Proposals / Pilots Sent', 'As qualified'],
              ] as const).map(([field, label, target]) => {
                const val = summary?.weekly_score[field] ?? 0;
                return (
                  <div key={field} className="flex-between" style={{ padding: '10px 12px', background: 'var(--bg-elevated)', borderRadius: 14 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{label}</div>
                      <div className="muted" style={{ fontSize: 12 }}>Target: {target}</div>
                    </div>
                    <div className="flex-wrap">
                      <button className="btn btn-sm" onClick={() => adjustScore(field, -1)}>−</button>
                      <strong className="mono-num" style={{ minWidth: 28, textAlign: 'center', fontSize: 16 }}>{val}</strong>
                      <button className="btn btn-sm btn-primary" onClick={() => adjustScore(field, 1)}>+</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">2–3 Hours/Day Weekly Operating Routine</h3>
            </div>
            <div className="row-stack" style={{ gap: 8 }}>
              {WEEKLY_SCHEDULE.map((row) => (
                <div key={row.day} style={{ padding: '10px 12px', background: 'var(--bg-elevated)', borderRadius: 12 }}>
                  <div className="flex-between">
                    <strong>{row.day}</strong>
                    <span className="badge badge-medium">{row.focus}</span>
                  </div>
                  <div className="muted" style={{ marginTop: 4 }}>{row.split}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: 7-DAY & 12-MONTH PLAYBOOK ROADMAP */}
      {tab === 'roadmap' && (
        <div className="row-stack" style={{ gap: 16 }}>
          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">First 7-Day Action Checklist</h3>
              </div>
              <div className="row-stack" style={{ gap: 8 }}>
                {FIRST_7_DAYS.map((item) => {
                  const done = Boolean(summary?.checklist[item.key]?.completed);
                  return (
                    <button
                      key={item.key}
                      className="task-row"
                      style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                      onClick={() => toggleChecklist(item.key, done)}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className={`btn btn-icon btn-xs ${done ? 'btn-success' : ''}`} style={{ width: 24, height: 24 }}>
                          <Check size={13} />
                        </span>
                        <span style={{ textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.65 : 1, fontSize: 13 }}>
                          {item.label}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Automation Menu & Pricing Guide</h3>
              </div>
              <div className="row-stack" style={{ gap: 8 }}>
                {PACKAGES.map((p) => (
                  <div key={p.name} className="flex-between" style={{ padding: '10px 12px', background: 'var(--bg-elevated)', borderRadius: 12 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{p.name}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{p.scope}</div>
                    </div>
                    <span className="badge badge-completed mono-num">{p.price}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">12-Month Execution Roadmap (Jan–Dec)</h3>
            </div>
            <div className="grid-3">
              {ROADMAP_12M.map((m) => {
                const done = Boolean(summary?.checklist[m.key]?.completed);
                return (
                  <button
                    key={m.key}
                    className="task-row"
                    style={{ textAlign: 'left', cursor: 'pointer', flexDirection: 'column', gap: 6 }}
                    onClick={() => toggleChecklist(m.key, done)}
                  >
                    <div className="flex-between" style={{ width: '100%' }}>
                      <span className="badge badge-medium">{m.month}</span>
                      <span className={`badge ${done ? 'badge-completed' : 'badge-low'}`}>{done ? 'Done' : 'Pending'}</span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{m.title}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{m.milestone}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: OUTREACH SCRIPTS, DISCOVERY & PROPOSALS */}
      {tab === 'scripts' && (
        <div className="row-stack" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Personalize Copy-Ready Outreach Scripts</h3>
            </div>
            <div className="grid-4" style={{ marginBottom: 12 }}>
              <div>
                <label className="field-label">Your Name</label>
                <input className="input" value={yourName} onChange={(e) => setYourName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Contact Name</label>
                <input className="input" value={targetName} onChange={(e) => setTargetName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Business Name</label>
                <input className="input" value={targetBiz} onChange={(e) => setTargetBiz(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Workflow Outcome</label>
                <input className="input" value={targetWorkflow} onChange={(e) => setTargetWorkflow(e.target.value)} />
              </div>
            </div>
            <label className="field-label">Specific Public Observation</label>
            <input className="input" value={targetObs} onChange={(e) => setTargetObs(e.target.value)} />
          </div>

          <div className="grid-3">
            {[
              ['1. First Contact (Email / LinkedIn)', script1],
              ['2. Polite Follow-up (4–6 Days)', script2],
              ['3. Post-Discovery Pilot Pitch', script3],
            ].map(([title, body]) => (
              <div key={title} className="card row-stack">
                <div className="flex-between">
                  <strong style={{ fontSize: 13.5 }}>{title}</strong>
                  <button className="btn btn-sm btn-primary" onClick={() => copyScript(body, title)}>
                    <Copy size={13} /> Copy
                  </button>
                </div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {body}
                </div>
              </div>
            ))}
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">7 Discovery Questions to Ask</h3>
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.75, color: 'var(--text-secondary)' }}>
                {DISCOVERY_QUESTIONS.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Proposal & Delivery Control Checklist</h3>
              </div>
              <div className="row-stack" style={{ gap: 8 }}>
                {PROPOSAL_CHECKLIST.map((item) => {
                  const done = Boolean(summary?.checklist[item.key]?.completed);
                  return (
                    <button
                      key={item.key}
                      className="task-row"
                      style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                      onClick={() => toggleChecklist(item.key, done)}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className={`btn btn-icon btn-xs ${done ? 'btn-success' : ''}`} style={{ width: 22, height: 22 }}>
                          <Check size={12} />
                        </span>
                        <span style={{ fontSize: 13, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.65 : 1 }}>
                          {item.label}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
