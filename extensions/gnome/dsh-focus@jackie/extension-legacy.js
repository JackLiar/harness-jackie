/**
 * DSH Focus, legacy variant for GNOME Shell 42-44: focuses the browser window
 * showing DeepSeek Harness, switching GNOME to the workspace that contains it.
 *
 * Behavior is line-for-line the same as `extension.js`; only the module system
 * differs, because GNOME Shell 45 moved extensions from CommonJS ('imports.*'
 * with top-level `enable`/`disable`) to ES modules. `install.sh` copies this
 * file as `extension.js` on those older shells.
 *
 * The DSH notifier plugin calls `org.jackie.DshFocus.Activate` over the session
 * bus when a desktop notification is clicked. It finds the window by title
 * (preferred) or falls back to the most recent window of the given desktop app.
 * The extension only activates windows; it executes nothing.
 */

const Gio = imports.gi.Gio
const Meta = imports.gi.Meta
const Shell = imports.gi.Shell
const Main = imports.ui.main
const ExtensionUtils = imports.misc.extensionUtils

/** Session-bus name the DSH notifier plugin calls. */
const BUS_NAME = 'org.jackie.DshFocus'

/** Object path serving the interface below. */
const OBJECT_PATH = '/org/jackie/DshFocus'

/** Exported interface: one activation request plus a diagnostics probe. */
const INTERFACE_XML = `<node>
  <interface name="org.jackie.DshFocus">
    <method name="Activate">
      <arg type="s" direction="in" name="title"/>
      <arg type="s" direction="in" name="appId"/>
      <arg type="s" direction="out" name="result"/>
    </method>
    <method name="Ping">
      <arg type="s" direction="out" name="version"/>
    </method>
  </interface>
</node>`

/** The exported service; keep the logic in sync with `extension.js`. */
var DshFocusService = class DshFocusService {
  /** @returns {string} the extension version, for post-login verification. */
  Ping() {
    const version = ExtensionUtils.getCurrentExtension().metadata?.version
    return version === undefined ? '1' : String(version)
  }

  /**
   * Focus the DeepSeek Harness window.
   * @param {string} title - window-title substring to prefer, such as `DeepSeek Harness`.
   * @param {string} appId - desktop id of the browser, such as `com.microsoft.Edge.desktop`.
   * @returns {'window'|'app'|'none'} whether a titled window, only the app, or nothing was focused.
   */
  Activate(title, appId) {
    const wanted = String(title ?? '').trim().toLowerCase()
    const app = typeof appId === 'string' && appId !== ''
      ? Shell.AppSystem.get_default().lookup_app(appId)
      : null
    const appWindows = app?.get_windows?.() ?? []
    const matchesTitle = window => wanted !== ''
      && String(window.get_title() ?? '').toLowerCase().includes(wanted)

    const titled = appWindows.find(matchesTitle)
    if (titled !== undefined) {
      Main.activateWindow(titled)
      return 'window'
    }

    if (wanted !== '') {
      const manager = global.workspace_manager
      for (let index = 0; index < manager.get_n_workspaces(); index += 1) {
        const workspace = manager.get_workspace_by_index(index)
        const found = global.display.get_tab_list(Meta.TabList.NORMAL_ALL, workspace).find(matchesTitle)
        if (found !== undefined) {
          Main.activateWindow(found)
          return 'window'
        }
      }
    }

    if (appWindows.length > 0) {
      Main.activateWindow(appWindows[0])
      return 'app'
    }
    return 'none'
  }
}

/** The exported object and its bus-name ownership, while the extension is enabled. */
let _exported = null
let _ownerId = 0

function enable() {
  _exported = Gio.DBusExportedObject.wrapJSObject(INTERFACE_XML, new DshFocusService())
  _exported.export(Gio.DBus.session, OBJECT_PATH)
  _ownerId = Gio.bus_own_name_on_connection(
    Gio.DBus.session, BUS_NAME, Gio.BusNameOwnerFlags.NONE, null, null)
}

function disable() {
  if (_exported !== null) {
    _exported.unexport()
    _exported = null
  }
  if (_ownerId !== 0) {
    Gio.bus_unown_name(_ownerId)
    _ownerId = 0
  }
}
