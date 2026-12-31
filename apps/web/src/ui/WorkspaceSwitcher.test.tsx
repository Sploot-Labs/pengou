// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

let workspaces: { tenantId: string; name: string; role: string }[] = []
vi.mock('../api/workspace-context', () => ({
  useWorkspacesOptional: () => ({ tenancyMode: 'multi', workspaces, activeTenantId: 't1', setActive: vi.fn() }),
}))

import { WorkspaceSwitcher } from './WorkspaceSwitcher'

const renderSwitcher = (names: string[]) => {
  workspaces = names.map((name, i) => ({ tenantId: `t${i + 1}`, name, role: 'member' }))
  return render(
    <MemoryRouter>
      <WorkspaceSwitcher />
    </MemoryRouter>,
  )
}

describe('WorkspaceSwitcher', () => {
  afterEach(cleanup)

  it('ne rend rien avec un seul espace', () => {
    const { container } = renderSwitcher(['Julien'])
    expect(container).toBeEmptyDOMElement()
  })

  it('propose la liste, sans lien « Gérer », avec deux espaces', () => {
    renderSwitcher(['Julien', 'Équipe'])
    expect(screen.getByRole('combobox', { name: 'Workspace actif' })).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it("propose de créer un workspace quand il n'y en a aucun", () => {
    renderSwitcher([])
    expect(screen.getByRole('link', { name: 'Créer un workspace' })).toHaveAttribute('href', '/workspace')
  })
})
