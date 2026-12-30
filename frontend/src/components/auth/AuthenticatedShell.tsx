import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Leaf, LogOut, Menu, ShieldCheck, X, type LucideIcon } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

export interface NavItem {
  id: string
  label: string
  icon: LucideIcon
}

interface AuthenticatedShellProps {
  roleLabel: string
  breadcrumb: string
  navItems: NavItem[]
  activeNav: string
  onSelectNav: (id: string) => void
  children: React.ReactNode
}

export default function AuthenticatedShell({
  roleLabel,
  breadcrumb,
  navItems,
  activeNav,
  onSelectNav,
  children,
}: AuthenticatedShellProps) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)

  const initials = (user?.full_name || 'CL')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Leaf size={21} /></div>
          <div>
            <b>CIVICLENS</b>
            <small>URBAN INTELLIGENCE</small>
          </div>
          <button className="mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
            <X size={18} />
          </button>
        </div>

        <div className="ward-select">
          <span>
            <small>SIGNED IN AS</small>
            <b>{roleLabel}</b>
          </span>
        </div>

        <div className="nav-group">
          <p>WORKSPACE</p>
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeNav === item.id ? 'active' : ''}`}
                onClick={() => {
                  onSelectNav(item.id)
                  setMobileOpen(false)
                }}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>

        <div className="sidebar-bottom">
          <div className="privacy-note">
            <ShieldCheck size={17} />
            <span>
              <b>Verified session</b>
              <small>HttpOnly cookie + CSRF</small>
            </span>
          </div>
          <button type="button" className="nav-item" onClick={handleLogout}>
            <LogOut size={17} />
            <span>Sign out</span>
          </button>
          <div className="profile">
            <div className="avatar">{initials || 'U'}</div>
            <span>
              <b>{user?.full_name}</b>
              <small>{user?.email}</small>
            </span>
          </div>
        </div>
      </aside>

      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} />}

      <main className="main-area">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu />
          </button>
          <div className="crumb">CIVICLENS <span>/</span> {breadcrumb}</div>
          <div className="top-actions">
            <div className="ward-pill"><span className="live-dot" /> Authenticated</div>
            <div className="avatar">{initials || 'U'}</div>
          </div>
        </header>
        <div className="page-content">{children}</div>
      </main>
    </div>
  )
}
