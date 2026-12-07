import { ChoresPageProvider } from '../../pages/chores/ChoresPageProvider'
import { ChoresOverviewView } from '../../pages/chores/ChoresOverviewPage'
import { AppShell, type ShellView } from '../../pages/home/AppShell'
import { HomeScreen } from '../../pages/home/HomeScreen'
import { MoneyView } from '../../pages/home/MoneyView'
import { HouseView } from '../../pages/home/HouseView'
import { useChoresDemoState } from '../../hooks/useChoresDemoState'
import '../../pages/home/home.css'
import '../../components/chores/ui/chores.css'

/**
 * Developer 03 development preview: a preview-owned app shell (Home / Chores /
 * Money / House) with the existing Chores demo provider mounted exactly once —
 * Home and Chores share the same demo state. Money and House are friendly
 * empty states until Developers 02/04 integrate their modules. This preview
 * navigation is separate from the shared production layout and routes.
 */
export default function ChoresPreview() {
  const chores = useChoresDemoState()
  const userName = chores.memberName(chores.state.currentUserId)

  return (
    <ChoresPageProvider>
      <AppShell
        userName={userName}
        renderView={(view: ShellView) => {
          if (view === 'home') {
            return (
              <div className="chores-scope">
                <HomeScreen />
              </div>
            )
          }
          if (view === 'money') return <MoneyView />
          if (view === 'house') return <HouseView />
          return (
            <div className="chores-scope">
              <ChoresOverviewView />
            </div>
          )
        }}
      />
    </ChoresPageProvider>
  )
}
