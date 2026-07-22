import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

export default class LeftPanelExtension extends Extension {
    enable() {
        this._retryId = 0;
        this._clockTimerId = 0;

        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._init();
            return GLib.SOURCE_REMOVE;
        });
    }

    _init() {
        try {
            this._dateMenu = Main.panel.statusArea.dateMenu;
            this._quickSettings = Main.panel.statusArea.quickSettings;
            this._dockExt = Main.extensionManager.lookup('ubuntu-dock@ubuntu.com');

            this._hidePanel();
            this._scheduleRetry();
        } catch (e) {
            logError(e, 'leftpanel init');
        }
    }

    _hidePanel() {
        Main.panel._updatePanel = () => {};
        Main.panel.hide();
    }

    _showPanel() {
        Main.panel.show();
    }

    _scheduleRetry() {
        this._retryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
            this._retryId = 0;
            this._tryDock();
            return GLib.SOURCE_REMOVE;
        });
    }

    _tryDock() {
        if (this._disabled) return;
        if (!this._dockExt || !this._dockExt.stateObj || !this._dockExt.dir) {
            this._scheduleRetry();
            return;
        }
        try {
            const dm = this._dockExt.stateObj.dockManager;
            if (!dm || !dm.mainDock || !dm.mainDock.dash) {
                this._scheduleRetry();
                return;
            }

            const dash = dm.mainDock.dash;
            const boxContainer = dash._boxContainer;
            const showAppsIcon = dash._showAppsIcon;
            const qs = this._quickSettings;
            const dmMenu = this._dateMenu;
            const iconSize = dash.iconSize;

            this._indicatorChildren = [...qs._indicators];
            const row1 = new St.BoxLayout({
                x_align: Clutter.ActorAlign.CENTER, x_expand: true,
            });
            for (const c of [qs._network, qs._volumeOutput]) {
                if (c && c.get_parent() === qs._indicators) {
                    qs._indicators.remove_child(c);
                    row1.add_child(c);
                }
            }
            for (const child of this._indicatorChildren) {
                if (child !== qs._network && child !== qs._volumeOutput && child !== qs._system)
                    child.hide();
            }

            qs._indicators.vertical = true;
            qs._indicators.remove_all_children();
            qs._indicators.add_child(row1);
            qs._indicators.add_child(qs._system);

            if (qs._system && qs._system._percentageLabel)
                qs._system._percentageLabel.visible = true;

            qs.container.add_style_class_name('left-panel-status');
            qs.container.set_width(iconSize);

            const dateLabel = new St.Label({
                text: '', style_class: 'left-panel-date',
                x_expand: true, x_align: Clutter.ActorAlign.CENTER,
            });
            const timeLabel = new St.Label({
                text: '', style_class: 'left-panel-time',
                x_expand: true, x_align: Clutter.ActorAlign.CENTER,
            });
            const clockBox = new St.BoxLayout({
                vertical: true, style_class: 'left-panel-clock',
                x_expand: true, y_expand: false,
            });
            clockBox.add_child(dateLabel);
            clockBox.add_child(timeLabel);

            const origChild = dmMenu.get_first_child();
            if (origChild) {
                dmMenu.remove_child(origChild);
                dmMenu.add_child(clockBox);
            }

            dmMenu.container.add_style_class_name('left-panel-date-container');
            dmMenu.container.set_width(iconSize);

            this._clockBox = clockBox;
            this._clockDate = dateLabel;
            this._clockTime = timeLabel;
            this._updateClock();
            this._clockTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
                this._updateClock();
                return GLib.SOURCE_CONTINUE;
            });

            boxContainer.insert_child_at_index(qs.container, 0);
            if (showAppsIcon.get_parent() === boxContainer)
                boxContainer.insert_child_above(dmMenu.container, showAppsIcon);
            else
                boxContainer.add_child(dmMenu.container);

            this._qsContainer = qs.container;
        } catch (e) {
            logError(e, 'leftpanel dock');
            this._scheduleRetry();
        }
    }

    _updateClock() {
        if (!this._clockDate || !this._clockTime) return;
        try {
            const now = GLib.DateTime.new_now_local();
            this._clockDate.text = now.format('%e %b').trim();
            this._clockTime.text = now.format('%H:%M');
        } catch (e) {
            logError(e, 'leftpanel clock');
        }
    }

    disable() {
        this._disabled = true;
        if (this._retryId) {
            GLib.source_remove(this._retryId);
            this._retryId = 0;
        }
        if (this._clockTimerId) {
            GLib.source_remove(this._clockTimerId);
            this._clockTimerId = 0;
        }

        try {
            if (this._qsContainer)
                this._qsContainer.get_parent()?.remove_child(this._qsContainer);
        } catch (e) {}

        try {
            if (this._dateMenu && this._dateMenu.container)
                this._dateMenu.container.get_parent()?.remove_child(this._dateMenu.container);
        } catch (e) {}

        if (global.stage) {
            try { this._showPanel(); } catch (e) {}
        }
    }
}
