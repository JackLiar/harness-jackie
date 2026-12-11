/**
 * DSH Focus: a tiny GNOME Shell extension that focuses the browser window
 * showing DeepSeek Harness, switching GNOME to the workspace that contains it.
 *
 * The DSH notifier plugin calls `org.jackie.DshFocus.Activate` over the session
 * bus when a desktop notification is clicked. It finds the window by title
 * (preferred) or falls back to the most recent window of the given desktop app.
 * The extension only activates windows; it executes nothing.
 */

import Gio from 'gi://Gio'
import Meta from 'gi://Meta'
import Shell from 'gi://Shell'
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js'
import * as Main from 'resource:///org/gnome/shell/ui/main.js'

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

export default class DshFocusExtension extends Extension {
  enable() {
    this._exported = Gio.DBusExportedObject.wrapJSObject(INTERFACE_XML, this)
    this._exported.export(Gio.DBus.session, OBJECT_PATH)
    this._ownerId = Gio.bus_own_name_on_connection(
      Gio.DBus.session, BUS_NAME, Gio.BusNameOwnerFlags.NONE, null, null)
  }

  disable() {
    if (this._exported !== undefined) {
      this._exported.unexport()
      this._exported = undefined
    }
    if (this._ownerId !== undefined) {
      Gio.bus_unown_name(this._ownerId)
      this._ownerId = undefined
    }
  }

  /** @returns {string} the extension version, for post-login verification. */
  Ping() {
    const version = this.metadata?.version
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
