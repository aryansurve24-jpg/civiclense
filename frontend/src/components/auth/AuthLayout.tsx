import React from 'react'
import { Link } from 'react-router-dom'
import { Leaf, ShieldCheck } from 'lucide-react'

interface AuthLayoutProps {
  children: React.ReactNode
  wide?: boolean
}

export default function AuthLayout({ children, wide = false }: AuthLayoutProps) {
  return (
    <div className="auth-shell">
      <header className="auth-topbar">
        <Link to="/login" className="auth-brand">
          <span className="brand-mark"><Leaf size={20} /></span>
          <span>
            <b>CIVICLENS</b>
            <small>URBAN INTELLIGENCE</small>
          </span>
        </Link>
        <div className="auth-topbar-note">
          <ShieldCheck size={15} /> Server-verified authentication
        </div>
      </header>

      <main className={`auth-main ${wide ? 'auth-main-wide' : ''}`}>
        {children}
      </main>

      <footer className="auth-footer">
        <span>CIVICLENS · Privacy-first civic intelligence</span>
        <span>HttpOnly cookie sessions · Argon2id hashing · CSRF protected</span>
      </footer>
    </div>
  )
}
