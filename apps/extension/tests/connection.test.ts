import { afterEach, describe, expect, it, vi } from 'vitest'
import { connect, clearError } from '../src/signing/operation'
import { useApp } from '../src/stores/app'
import { core } from '../src/services/platform'
import { connectionError } from '../src/services/native'

describe('Diagnóstico da porta nativa', () => {
  it.each([
    ['Access to the specified native messaging host is forbidden.', 'FORBIDDEN'],
    ['Acesso negado ao host', 'FORBIDDEN'],
    ['Specified native messaging host not found.', 'MISSING'],
    ['Host de mensagens nativas não encontrado', 'MISSING'],
    ['Failed to start native messaging host.', 'START_FAILED'],
    ['Native host has exited.', 'DISCONNECTED'],
    ['', 'DISCONNECTED'],
  ])('%s → %s', (message, code) => {
    const error = connectionError(message + ' EXEMPLO_PRIVADO')
    expect(error.code).toBe(code)
    expect(error.message).not.toMatch(/EXEMPLO_PRIVADO|resultado|repetir/i)
  })
})

// Exercise the service and store together with an in-memory port in Node.
describe('Detecção do Core e recuperação', () => {
  afterEach(() => {
    useApp.setState(useApp.getInitialState(), true)
    vi.unstubAllGlobals()
  })

  function simulate(mode: string) {
    const actions: string[] = []
    const runtime = {
      id: mode === 'wrongId' ? 'hjiancocgeeaojdejlandaaddpbppdmh' : core.extensionId,
      lastError: undefined as undefined | { message: string },
      connectNative: vi.fn(() => {
        let message: (data: unknown) => void
        let lost: () => void
        const attempt = runtime.connectNative.mock.calls.length
        return {
          disconnect: vi.fn(),
          onMessage: { addListener(fn: typeof message) { message = fn } },
          onDisconnect: { addListener(fn: typeof lost) { lost = fn } },
          postMessage(request: { requestId: string; action: string }) {
            const { action, requestId } = request
            actions.push(action)
            if (mode === 'persistent' || (attempt === 1 && (
              ['forbidden', 'missing'].includes(mode) ||
              (mode === 'transient' && action === 'listCertificates')
            ))) {
              runtime.lastError = { message: mode === 'forbidden'
                ? 'Access to the specified native messaging host is forbidden.'
                : mode === 'missing' ? 'Specified native messaging host not found.' : 'Native host has exited.' }
              lost()
              runtime.lastError = undefined
              return
            }
            const version = mode === 'old' && attempt === 1 ? '0.1.3' : core.version
            const data = action === 'getVersion' ? { version, protocolVersion: 1 } : []
            message({ requestId, success: true, data, errorCode: null, error: null, operationStatus: 'idle' })
          },
        }
      }),
    }
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('chrome', { runtime })
    return { actions, runtime }
  }

  it.each([
    ['forbidden', 'FORBIDDEN', 'forbidden'],
    ['missing', 'MISSING', 'missing'],
    ['old', 'VERSION', 'version'],
  ])('%s interrompe a consulta antes da listagem', async (mode, code, link) => {
    const { actions } = simulate(mode)
    await connect()
    expect(useApp.getState()).toMatchObject({ code, link, certs: [], version: '' })
    expect(actions).toEqual(['getVersion'])
    clearError()
    await connect()
    expect(useApp.getState()).toMatchObject({ link: 'ready', code: '', certs: [], version: core.version })
    expect(actions).toEqual(['getVersion', 'getVersion', 'listCertificates'])
  })

  it('recusa a cópia manual antes de abrir a porta', async () => {
    const { runtime } = simulate('wrongId')
    await connect()
    expect(runtime.connectNative).not.toHaveBeenCalled()
    expect(useApp.getState().code).toBe('EXTENSION_ID')
  })

  it('só repete uma consulta interrompida e aceita uma lista vazia', async () => {
    const { actions } = simulate('transient')
    await connect()
    expect(actions).toEqual(['getVersion', 'listCertificates', 'getVersion', 'listCertificates'])
    expect(useApp.getState()).toMatchObject({ link: 'ready', version: core.version, certs: [] })
  })

  it('limita a recuperação e não indica assinatura incerta ao detectar o Core', async () => {
    const { actions } = simulate('persistent')
    await connect()
    expect(actions).toEqual(['getVersion', 'getVersion'])
    expect(useApp.getState()).toMatchObject({ link: 'failed', code: 'DISCONNECTED', uncertain: false })
    expect(useApp.getState().error).not.toMatch(/resultado/i)
  })
})
