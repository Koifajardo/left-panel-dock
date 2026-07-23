import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

export default class LeftPanelExtension extends Extension {
    enable() {
        this._clockTimerId = 0;
        this._integrated = false;
        this._retryCount = 0;

        this._dateMenu = Main.panel.statusArea.dateMenu;
        this._quickSettings = Main.panel.statusArea.quickSettings;

        Main.panel._updatePanel = () => {};
        Main.panel.hide();

        this._findAndIntegrate();
    }

    _findAndIntegrate() {
        if (this._integrated) return;
        try {
            const ub = Main.extensionManager.lookup('ubuntu-dock@ubuntu.com');
            if (!ub?.dir) {
                this._retry();
                return;
            }
            const uri = ub.dir.get_child('docking.js').get_uri();

            import(uri).then(mod => {
                if (this._integrated) return;
                try {
                    const dm = mod?.DockManager?.getDefault?.();
                    const dash = dm?.mainDock?.dash;
                    if (dash && dash._boxContainer) {
                        this._dockManager = dm;
                        this._integrateDock(dash);
                        this._connectIconSizeChange();
                        return;
                    }
                } catch (e) {}

                const fallback = this._walk(global.stage, 0);
                if (fallback) {
                    this._integrateDock(fallback);
                } else {
                    this._retry();
                }
            }).catch(() => {
                const fallback = this._walk(global.stage, 0);
                if (fallback) {
                    this._integrateDock(fallback);
                } else {
                    this._retry();
                }
            });
        } catch (e) {
            this._retry();
        }
    }

    _retry() {
        if (this._integrated) return;
        this._retryCount++;
        if (this._retryCount > 120) return;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            this._findAndIntegrate();
            return GLib.SOURCE_REMOVE;
        });
    }

    _walk(actor, depth) {
        if (!actor || depth > 80) return null;
        try {
            if (actor.dash && actor.dash._boxContainer)
                return actor.dash;
        } catch (e) {}
        let kids;
        try { kids = actor.get_children(); } catch (e) { return null; }
        if (!kids) return null;
        for (let i = 0; i < kids.length; i++) {
            const r = this._walk(kids[i], depth + 1);
            if (r) return r;
        }
        return null;
    }

    _integrateDock(dash) {
        if (this._integrated) return;
        this._integrated = true;

        const iconSize = dash.iconSize;
        const boxContainer = dash._boxContainer;
        const showAppsIcon = dash._showAppsIcon;
        const qs = this._quickSettings;
        const dmMenu = this._dateMenu;

        if (dmMenu.menu?._boxPointer) {
            dmMenu.menu._boxPointer._userArrowSide = St.Side.LEFT;
            dmMenu.menu._boxPointer.updateArrowSide(St.Side.LEFT);
            dmMenu.menu._arrowAlignment = 0.5;
            dmMenu.menu._boxPointer.add_style_class_name('left-panel-popup');
        }
        if (qs.menu?._boxPointer) {
            qs.menu._boxPointer._userArrowSide = St.Side.LEFT;
            qs.menu._boxPointer.updateArrowSide(St.Side.LEFT);
            qs.menu._arrowAlignment = 0.0;
            qs.menu._boxPointer.add_style_class_name('left-panel-popup');
        }

        if (!qs._network || !qs._volumeOutput || !qs._system) {
            this._integrated = false;
            this._retry();
            return;
        }

        const horizontal = iconSize >= 48;
        this._row1 = new St.BoxLayout({
            vertical: !horizontal,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            style_class: 'left-panel-indicators-row',
        });
        this._row1.style = horizontal ? 'spacing: 6px;' : 'spacing: 2px;';
        for (const c of [qs._network, qs._volumeOutput]) {
            const parent = c.get_parent();
            if (parent) parent.remove_child(c);
            this._row1.add_child(c);
        }

        qs._indicators.vertical = true;
        qs._indicators.remove_all_children();
        qs._indicators.add_child(this._row1);

        if (qs._system && qs._system._indicator && qs._system._percentageLabel) {
            const sys = qs._system;
            const icon = sys._indicator;
            const pLabel = sys._percentageLabel;

            icon.add_style_class_name('left-panel-battery-icon');
            pLabel.add_style_class_name('left-panel-battery-percentage');
            pLabel.visible = iconSize >= 20;

            const iconParent = icon.get_parent();
            if (iconParent) iconParent.remove_child(icon);
            const labelParent = pLabel.get_parent();
            if (labelParent) labelParent.remove_child(pLabel);

            const batteryBox = new St.BoxLayout({
                vertical: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                x_expand: true,
                style_class: 'left-panel-battery-box',
            });
            batteryBox.add_child(icon);
            batteryBox.add_child(pLabel);

            sys.add_child(batteryBox);
            qs._indicators.add_child(sys);
        } else {
            qs._indicators.add_child(qs._system);
        }

        qs.container.add_style_class_name('left-panel-status');
        qs.container.set_width(iconSize);
        qs.container.y_expand = false;

        const showDate = iconSize >= 36;
        const dateLabel = new St.Label({
            text: '',
            style_class: 'left-panel-date',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
        const clockIcon = new St.Icon({
            icon_name: 'preferences-system-time-symbolic',
            style_class: 'left-panel-clock-icon',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
        const timeLabel = new St.Label({
            text: '',
            style_class: 'left-panel-time',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
        const clockBox = new St.BoxLayout({
            vertical: true,
            style_class: 'left-panel-clock',
            x_expand: true,
        });
        if (showDate)
            clockBox.add_child(dateLabel);
        else
            clockBox.add_child(clockIcon);
        clockBox.add_child(timeLabel);

        const origChild = dmMenu.get_first_child();
        if (origChild) {
            dmMenu.remove_child(origChild);
            dmMenu.add_child(clockBox);
        }

        dmMenu.container.add_style_class_name('left-panel-date-container');
        dmMenu.container.set_width(iconSize);
        dmMenu.container.y_expand = false;

        this._clockDate = dateLabel;
        this._clockTime = timeLabel;
        this._clockIcon = clockIcon;
        this._clockBox = clockBox;
        this._batteryPercentage = qs._system?._percentageLabel;
        this._updateClock();
        this._clockTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
            this._updateClock();
            return GLib.SOURCE_CONTINUE;
        });

        const rightBox = Main.panel._rightBox;
        this._trayChildren = [];
        this._trayContainer = new St.BoxLayout({
            vertical: !horizontal,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.FILL,
            x_expand: true,
            y_expand: false,
            style_class: 'left-panel-tray',
        });
        this._trayContainer.style = horizontal ? 'spacing: 4px;' : 'spacing: 2px;';
        if (rightBox) {
            for (const t of rightBox.get_children()) {
                if (t === qs.container || t === dmMenu.container)
                    continue;
                rightBox.remove_child(t);
                this._trayContainer.add_child(t);
                this._trayChildren.push(t);
            }
        }

        const qsParent = qs.container.get_parent();
        if (qsParent) qsParent.remove_child(qs.container);
        boxContainer.insert_child_at_index(qs.container, 0);
        boxContainer.insert_child_below(this._trayContainer, qs.container);

        const dmParent = dmMenu.container.get_parent();
        if (dmParent) dmParent.remove_child(dmMenu.container);
        if (showAppsIcon.get_parent() === boxContainer)
            boxContainer.insert_child_above(dmMenu.container, showAppsIcon);
        else
            boxContainer.add_child(dmMenu.container);

        this._qsContainer = qs.container;
        this._dmContainer = dmMenu.container;
        this._dockDash = dash;

        this._trayPollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            if (!this._integrated) return GLib.SOURCE_REMOVE;
            const rb = Main.panel._rightBox;
            if (rb) {
                for (const k of rb.get_children()) {
                    if (k === this._qsContainer || k === this._dmContainer)
                        continue;
                    if (this._trayChildren.includes(k))
                        continue;
                    rb.remove_child(k);
                    this._trayContainer?.add_child(k);
                    this._trayChildren.push(k);
                }
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _connectIconSizeChange() {
        if (!this._dockManager?.settings) return;
        this._iconSizeId = this._dockManager.settings.connect(
            'changed::dash-max-icon-size', () => this._updateLayout());
    }

    _updateLayout() {
        if (!this._row1 || !this._dockDash) return;
        const iconSize = this._dockDash.iconSize;
        const horizontal = iconSize >= 48;
        this._row1.vertical = !horizontal;
        this._row1.style = horizontal ? 'spacing: 6px;' : 'spacing: 2px;';
        this._qsContainer.set_width(iconSize);
        if (this._dmContainer)
            this._dmContainer.set_width(iconSize);

        if (this._trayContainer) {
            this._trayContainer.vertical = !horizontal;
            this._trayContainer.style = horizontal ? 'spacing: 4px;' : 'spacing: 2px;';
        }

        if (this._batteryPercentage)
            this._batteryPercentage.visible = iconSize >= 20;

        if (this._clockDate) {
            const showDate = iconSize >= 36;
            const parent = this._clockDate.get_parent();
            const iconParent = this._clockIcon?.get_parent();
            if (showDate) {
                if (iconParent) iconParent.remove_child(this._clockIcon);
                if (!parent) this._clockBox?.insert_child_at_index(this._clockDate, 0);
            } else {
                if (parent) parent.remove_child(this._clockDate);
                if (!iconParent) this._clockBox?.insert_child_at_index(this._clockIcon, 0);
            }
        }
    }

    _updateClock() {
        if (!this._clockDate || !this._clockTime) return;
        try {
            const now = GLib.DateTime.new_now_local();
            this._clockDate.text = now.format('%e %b').trim();
            this._clockTime.text = now.format('%H:%M');
        } catch (e) {}
    }

    disable() {
        if (this._trayPollId) {
            GLib.source_remove(this._trayPollId);
            this._trayPollId = 0;
        }

        if (this._iconSizeId && this._dockManager?.settings) {
            this._dockManager.settings.disconnect(this._iconSizeId);
            this._iconSizeId = 0;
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
            if (this._dmContainer)
                this._dmContainer.get_parent()?.remove_child(this._dmContainer);
        } catch (e) {}

        if (this._trayChildren) {
            for (const t of this._trayChildren) {
                try {
                    const parent = t.get_parent();
                    if (parent) parent.remove_child(t);
                    Main.panel._rightBox.add_child(t);
                } catch (e) {}
            }
            this._trayChildren = null;
        }

        if (global.stage) {
            try { Main.panel.show(); } catch (e) {}
        }
    }
}