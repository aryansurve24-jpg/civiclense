import { Link } from 'react-router-dom'
import { ArrowRight, Building2, Shield, UserCheck } from 'lucide-react'
import AuthLayout from '../components/auth/AuthLayout'

const portals = [
  {
    to: '/login/citizen',
    registerTo: '/register/citizen',
    registerLabel: 'Create citizen account',
    icon: UserCheck,
    title: 'Citizen',
    desc: 'Track personal waste contributions and view community activity with a private account.',
  },
  {
    to: '/login/organisation',
    registerTo: '/register/organisation',
    registerLabel: 'Apply as NGO / Authority',
    icon: Building2,
    title: 'NGO / Municipal Authority',
    desc: 'Coordinate ward inspections, manage team members, and review evidence-backed priorities.',
  },
  {
    to: '/login/admin',
    registerTo: null,
    registerLabel: null,
    icon: Shield,
    title: 'Platform Administrator',
    desc: 'Restricted governance portal for organisation approvals, provisioning, and audit review.',
  },
]

export default function LoginLandingPage() {
  return (
    <AuthLayout wide>
      <div className="auth-hero">
        <div className="auth-eyebrow">CIVICLENS · URBAN INTELLIGENCE</div>
        <h1>Building cleaner communities, together.</h1>
        <p>Your actions. Your community. A measurable environmental impact.</p>
      </div>

      <div className="portal-grid">
        {portals.map((p) => {
          const Icon = p.icon
          return (
            <article key={p.to} className="portal-card">
              <div className="portal-icon"><Icon size={22} /></div>
              <h2>{p.title}</h2>
              <p>{p.desc}</p>
              <div className="portal-actions">
                <Link to={p.to} className="auth-btn-primary">
                  Sign in <ArrowRight size={15} />
                </Link>
                {p.registerTo && p.registerLabel && (
                  <Link to={p.registerTo} className="auth-link-subtle">
                    {p.registerLabel}
                  </Link>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </AuthLayout>
  )
}
