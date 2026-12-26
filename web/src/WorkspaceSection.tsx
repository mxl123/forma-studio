import { Suspense, Component, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { Loading } from './ui'

// A tab left open over a deployment may request an old asset. Keep the
// workspace and its pending saves mounted, and let the user decide when to reload.
export class WorkspaceSection extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <div className="loading" role="alert" style={{ minHeight: '100%', padding: 16, flexWrap: 'wrap' }}>
          <span>此区域加载失败，请确认修改已同步后刷新。</span>
          <button className="soft" onClick={() => location.reload()}>
            <RefreshCw />
            刷新页面
          </button>
        </div>
      )
    return <Suspense fallback={<Loading />}>{this.props.children}</Suspense>
  }
}
