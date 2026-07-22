import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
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
            this._retryDock();
        } catch (e) {
            logError(e, 'leftpanel init');
        }
    }

    _hidePanel() {
        Main.panel._updatePanel = () => {};
        Main.panel.set_position(0, -200);
        Main.panel.hide();
    }

    _showPanel() {
        Main.panel.show();
        Main.panel.set_position(0, 0);
    }

    _retryDock() {
        if (!this._dockExt || !this._dockExt.stateObj) {
            this._scheduleRetry();
            return;
        }
        try {
            const uri = this._dockExt.dir.get_child('extension.js').get_uri();
            import(uri).then(mod => this._onDockLoaded(mod)).catch(() => this._scheduleRetry());
        } catch (e) {
            this._scheduleRetry();
        }
    }

    _scheduleRetry() {
        this._retryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
            this._retryId = 0;
            this._retryDock();
            return GLib.SOURCE_REMOVE;
        });
    }

    _onDockLoaded(mod) {
        if (this._disabled) return;
        const dm = mod.dockManager;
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
            if (c) {
                if (c.get_parent() === qs._indicators)
                    qs._indicators.remove_child(c);
                row1.add_child(c);
            }
        }
        for (const child of this._indicatorChildren) {
            if (child !== qs._network && child !== qs._volumeOutput && child !== qs._system)
                child.hide();
        }

        this._originalIndicatorsLayout = qs._indicators.layout_manager;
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

        this._dateMenuOriginalChild = dmMenu.get_first_child();
        if (this._dateMenuOriginalChild) {
            dmMenu.remove_child(this._dateMenuOriginalChild);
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

        if (dmMenu.menu) {
            dmMenu.menu._boxPointer._userArrowSide = St.Side.RIGHT;
            dmMenu.menu._boxPointer._arrowSide = St.Side.RIGHT;
            dmMenu.menu._arrowSide = St.Side.RIGHT;
        }
        if (qs.menu) {
            qs.menu._boxPointer._userArrowSide = St.Side.RIGHT;
            qs.menu._boxPointer._arrowSide = St.Side.RIGHT;
            qs.menu._arrowSide = St.Side.RIGHT;
        }

        this._dockSettings = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.dash-to-dock'});
        this._dockSettingsId = this._dockSettings.connect('changed::dash-max-icon-size', () => {
            if (this._disabled) return;
            const s = this._dockSettings.get_int('dash-max-icon-size');
            if (s > 0) {
                qs.container.set_width(s);
                dmMenu.container.set_width(s);
            }
        });

        boxContainer.insert_child_at_index(qs.container, 0);
        if (showAppsIcon.get_parent() === boxContainer)
            boxContainer.insert_child_above(dmMenu.container, showAppsIcon);
        else
            boxContainer.add_child(dmMenu.container);

        this._qsContainer = qs.container;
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
        if (this._dockSettingsId && this._dockSettings) {
            this._dockSettings.disconnect(this._dockSettingsId);
            this._dockSettings = null;
        }

        try {
            if (this._qsContainer && this._qsContainer.get_stage())
                this._qsContainer.get_parent().remove_child(this._qsContainer);
        } catch (e) {}

        try {
            if (this._dateMenu && this._dateMenu.container && this._dateMenu.container.get_stage())
                this._dateMenu.container.get_parent().remove_child(this._dateMenu.container);
        } catch (e) {}

        if (global.stage) {
            try { this._showPanel(); } catch (e) {}
        }
    }
}
