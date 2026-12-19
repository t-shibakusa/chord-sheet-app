import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
  componentStack: string
  copied: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    error: null,
    componentStack: '',
    copied: false,
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack)
    this.setState({ componentStack: info.componentStack ?? '' })
  }

  private handleCopy = async () => {
    const { error, componentStack } = this.state
    const detail = [
      error ? `${error.name}: ${error.message}` : 'Unknown error',
      error?.stack ?? '',
      componentStack ? `Component Stack:${componentStack}` : '',
    ].filter(Boolean).join('\n\n')
    try {
      await navigator.clipboard.writeText(detail)
      this.setState({ copied: true })
    } catch {
      // Ignore clipboard permission errors
    }
  }

  render() {
    const { error, componentStack, copied } = this.state
    if (!error) return this.props.children

    return (
      <main className="mx-auto flex min-h-screen max-w-2xl items-center justify-center p-6">
        <div className="dialog-card w-full space-y-4 p-6 shadow-xl" role="alert">
          <h1 className="text-lg font-bold text-red-700">画面の表示中にエラーが発生しました</h1>
          <p className="text-sm">
            アプリが一時的に停止しました。下のボタンから再表示または再読み込みできます。保存済みの譜面データはブラウザ内に残っています。
          </p>
          <div className="rounded border bg-white/80 p-3 font-mono text-xs text-red-800">
            <p className="font-bold">{error.name}: {error.message}</p>
            {componentStack && (
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px] opacity-80">
                {componentStack.trim()}
              </pre>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="button-primary"
              onClick={() => this.setState({ error: null, componentStack: '', copied: false })}
            >
              画面を再表示する
            </button>
            <button
              type="button"
              className="menu-button"
              onClick={() => window.location.reload()}
            >
              ページを再読み込み
            </button>
            <button
              type="button"
              className="menu-button"
              onClick={() => void this.handleCopy()}
            >
              {copied ? 'コピーしました' : 'エラー詳細をコピー'}
            </button>
          </div>
        </div>
      </main>
    )
  }
}
