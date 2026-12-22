import type { ButtonHTMLAttributes, ReactNode } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode
  size?: 'small' | 'medium'
  tone?: 'primary' | 'secondary' | 'danger'
}

export function Button({ children, size = 'medium', tone = 'secondary', className = '', ...props }: ButtonProps) {
  return (
    <button className={`button button-${tone} button-${size} ${className}`} type="button" {...props}>
      {children}
    </button>
  )
}
