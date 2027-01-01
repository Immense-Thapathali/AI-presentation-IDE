import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, apiMode, ApiClientError } from '../api'
import { useWorkspaceStore } from '../store/workspace'
import { Welcome } from './Welcome'

const initialLoad = useWorkspaceStore.getState().load

describe('Welcome', () => {
  beforeEach(() => {
    localStorage.clear()
    useWorkspaceStore.setState({
      error: null,
      loading: false,
      load: initialLoad,
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('offers open, demo, create, and recent-project states', () => {
    render(<Welcome />)
    expect(
      screen.getByRole('button', { name: 'Open project' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Open demo project/ }),
    ).toBeInTheDocument()
    if (apiMode === 'live') {
      expect(
        screen.getByRole('button', { name: 'Open Maxwell demo' }),
      ).toBeInTheDocument()
    } else {
      expect(
        screen.queryByRole('button', { name: 'Open Maxwell demo' }),
      ).not.toBeInTheDocument()
    }
    expect(
      screen.getByRole('button', { name: 'Create project' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Project path')).toHaveValue(
      apiMode === 'mock' ? './demo-lecture' : './fixtures/demo-lecture',
    )
    expect(screen.getByText('No recent projects')).toBeInTheDocument()
  })

  it('creates a project from its title alone', async () => {
    const createProject = vi
      .spyOn(api, 'createProject')
      .mockRejectedValue(new ApiClientError('VALIDATION_ERROR', 'stop'))
    render(<Welcome />)
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: ' Théorie: waves & fields! ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() =>
      expect(createProject).toHaveBeenCalledWith(
        expect.objectContaining({ path: './théorie-waves-fields' }),
      ),
    )
  })

  it('offers the existing project only while its path is still meant', async () => {
    vi.spyOn(api, 'createProject').mockRejectedValue(
      new ApiClientError('INVALID_PROJECT', 'exists'),
    )
    render(<Welcome />)
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(
      await screen.findByText(/already exists at .\/my-presentation/),
    ).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Optics' },
    })
    expect(screen.queryByText(/already exists/)).not.toBeInTheDocument()
  })

  it('opens the seeded Maxwell project in live mode', () => {
    if (apiMode !== 'live') return
    const load = vi.fn()
    useWorkspaceStore.setState({ load })
    render(<Welcome />)

    fireEvent.click(screen.getByRole('button', { name: 'Open Maxwell demo' }))

    expect(load).toHaveBeenCalledWith(
      import.meta.env.VITE_DEMO_MAXWELL_PROJECT_PATH ||
        './fixtures/maxwell-equations',
    )
  })

  it('creates a Typst deck when that engine is chosen', async () => {
    const createProject = vi
      .spyOn(api, 'createProject')
      .mockRejectedValueOnce(new ApiClientError('VALIDATION_ERROR', 'stop'))
    render(<Welcome />)

    fireEvent.change(screen.getByLabelText('Slide engine'), {
      target: { value: 'typst' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    await waitFor(() =>
      expect(createProject).toHaveBeenCalledWith(
        expect.objectContaining({ engine: 'typst' }),
      ),
    )
  })

  it('offers a LaTeX compiler only for Beamer and passes it on', async () => {
    const createProject = vi
      .spyOn(api, 'createProject')
      .mockRejectedValue(new ApiClientError('VALIDATION_ERROR', 'stop'))
    render(<Welcome />)
    const create = screen.getByRole('button', { name: 'Create project' })

    expect(screen.getByLabelText('LaTeX compiler')).toHaveValue('pdflatex')
    fireEvent.change(screen.getByLabelText('LaTeX compiler'), {
      target: { value: 'xelatex' },
    })
    fireEvent.click(create)
    await waitFor(() =>
      expect(createProject).toHaveBeenLastCalledWith(
        expect.objectContaining({ latexCompiler: 'xelatex' }),
      ),
    )

    await waitFor(() => expect(create).toBeEnabled())
    fireEvent.change(screen.getByLabelText('Slide engine'), {
      target: { value: 'typst' },
    })
    expect(screen.queryByLabelText('LaTeX compiler')).not.toBeInTheDocument()
    fireEvent.click(create)
    await waitFor(() => expect(createProject).toHaveBeenCalledTimes(2))
    expect(createProject.mock.lastCall?.[0]).not.toHaveProperty('latexCompiler')
  })

  it('keeps create inputs and offers to open the existing project on collision', async () => {
    vi.spyOn(api, 'createProject').mockRejectedValueOnce(
      new ApiClientError(
        'INVALID_PROJECT',
        'The selected directory already contains project data.',
      ),
    )
    const openProject = vi.spyOn(api, 'openProject')
    render(<Welcome />)

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'My retained title' },
    })
    fireEvent.change(screen.getByLabelText('New project path'), {
      target: { value: './existing-lecture' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    expect(
      await screen.findByText(/nothing was overwritten/i),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).not.toHaveTextContent('INVALID_PROJECT')
    expect(api.createProject).toHaveBeenCalledWith({
      path: './existing-lecture',
      title: 'My retained title',
      engine: 'beamer',
      latexCompiler: 'pdflatex',
    })
    expect(screen.getByLabelText('Title')).toHaveValue('My retained title')
    expect(screen.getByLabelText('New project path')).toHaveValue(
      './existing-lecture',
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Open existing project' }),
    )
    await waitFor(() =>
      expect(openProject).toHaveBeenCalledWith({
        path: './existing-lecture',
      }),
    )
  })

  it('clears the collision error when choosing a new path without losing the title', async () => {
    vi.spyOn(api, 'createProject').mockRejectedValueOnce(
      new ApiClientError(
        'INVALID_PROJECT',
        'The selected directory already contains project data.',
      ),
    )
    render(<Welcome />)

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'My retained title' },
    })
    fireEvent.change(screen.getByLabelText('New project path'), {
      target: { value: './existing-lecture' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(
      await screen.findByText(/nothing was overwritten/i),
    ).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('New project path'), {
      target: { value: './fresh-lecture' },
    })

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('My retained title')
    expect(screen.getByLabelText('New project path')).toHaveValue(
      './fresh-lecture',
    )
  })
})
