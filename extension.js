import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import St from 'gi://St';

export default class LeftPanelExtension extends Extension {
    enable() {
        this._saved = [];
        this._retryId = 0;
        this._clockTimerId = 0;

        try {
            const dateMenu = Main.panel.statusArea.dateMenu;
            const quickSettings = Main.panel.statusArea.quickSettings;
            this._dateMenu = dateMenu;
            this._quickSettings = quickSettings;

            this._saveWidget(dateMenu.container);
            this._saveWidget(quickSettings.container);

            this._removeFromParent(dateMenu.container);
            this._removeFromParent(quickSettings.container);

            this._originalUpdatePanel = Main.panel._updatePanel;
            Main.panel._updatePanel = () => {};

            Main.panel.hide();

            this._fixRunCommand();
            this._addToDock();
        } catch (e) {
            logError(e, 'leftpanel enable');
        }
    }

    async _addToDock() {
        let dash = null;

        try {
            const dockExt = Main.extensionManager.lookup('ubuntu-dock@ubuntu.com');
            if (dockExt && dockExt.stateObj && dockExt.dir) {
                const uri = dockExt.dir.get_child('extension.js').get_uri();
                const mod = await import(uri);
                const dm = mod.dockManager;
                if (dm && dm.mainDock && dm.mainDock.dash)
                    dash = dm.mainDock.dash;
            }
        } catch (e) {
            logError(e, 'leftpanel');
        }

        if (!dash) {
            this._retryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
                this._retryId = 0;
                this._addToDock();
                return GLib.SOURCE_REMOVE;
            });
            return;
        }

        const boxContainer = dash._boxContainer;
        const showAppsIcon = dash._showAppsIcon;
        const qs = this._quickSettings;
        const dm = this._dateMenu;
        const iconSize = dash.iconSize;

        this._indicatorChildren = [...qs._indicators];
        for (const child of this._indicatorChildren) {
            if (child !== qs._network && child !== qs._volumeOutput && child !== qs._system)
                child.hide();
        }

        if (qs._system && qs._system._percentageLabel) {
            qs._system._percentageLabel.visible = true;
        }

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

        this._originalIndicatorsLayout = qs._indicators.layout_manager;
        qs._indicators.vertical = true;
        qs._indicators.remove_all_children();
        qs._indicators.add_child(row1);
        qs._indicators.add_child(qs._system);
        qs.container.add_style_class_name('left-panel-status');
        this._applyWidth(iconSize);
        this._dockSettings = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.dash-to-dock'});
        this._dockSettingsId = this._dockSettings.connect('changed::dash-max-icon-size', () => {
            const newSize = this._dockSettings.get_int('dash-max-icon-size');
            if (newSize > 0)
                this._applyWidth(newSize);
        });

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

        this._dateMenuOriginalChild = dm.get_first_child();
        if (this._dateMenuOriginalChild) {
            this._dateMenu.remove_child(this._dateMenuOriginalChild);
            dm.add_child(clockBox);
        }

        dm.container.add_style_class_name('left-panel-date-container');

        if (dm.menu) {
            const bp = dm.menu._boxPointer;
            bp._userArrowSide = St.Side.RIGHT;
            bp._arrowSide = St.Side.RIGHT;
            dm.menu._arrowSide = St.Side.RIGHT;
            bp.setPosition(dm.menu.sourceActor, dm.menu._arrowAlignment);
        }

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
            boxContainer.insert_child_above(dm.container, showAppsIcon);
        else
            boxContainer.add_child(dm.container);

        this._qsContainer = qs.container;

        if (qs.menu) {
            const bp = qs.menu._boxPointer;
            bp._userArrowSide = St.Side.RIGHT;
            bp._arrowSide = St.Side.RIGHT;
            qs.menu._arrowSide = St.Side.RIGHT;
            bp.setPosition(qs.menu.sourceActor, qs.menu._arrowAlignment);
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

    _applyWidth(w) {
        const qs = this._quickSettings;
        const dm = this._dateMenu;
        if (qs) {
            qs.container.x_expand = false;
            qs.container.set_width(w);
        }
        if (dm) {
            dm.container.x_expand = false;
            dm.container.set_width(w);
        }
    }

    _fixRunCommand() {
        try {
            const rd = Main.panel._runDialog;
            if (rd) {
                const orig = rd._getPosition.bind(rd);
                rd._getPosition = () => {
                    const [w, h] = global.stage.get_size();
                    return {
                        x: Math.round((w - 400) / 2),
                        y: Math.round((h - 300) / 3),
                        width: 400,
                        height: 300,
                    };
                };
            }
        } catch (e) {
            logError(e, 'leftpanel fixRunCommand');
        }
    }

    disable() {
        try {
            if (this._retryId) {
                GLib.source_remove(this._retryId);
                this._retryId = 0;
            }
            if (this._clockTimerId) {
                GLib.source_remove(this._clockTimerId);
                this._clockTimerId = 0;
            }

            if (this._qsContainer) {
                this._removeFromParent(this._qsContainer);
                this._qsContainer = null;
            }

            if (this._clockBox && this._dateMenuOriginalChild) {
                this._dateMenu.remove_child(this._clockBox);
                this._dateMenu.add_child(this._dateMenuOriginalChild);
                this._clockBox = null;
                this._dateMenuOriginalChild = null;
            }

            if (this._dateMenu) {
                this._dateMenu.container.remove_style_class_name('left-panel-date-container');
                if (this._dateMenu.menu) {
                    const bp = this._dateMenu.menu._boxPointer;
                    bp._userArrowSide = St.Side.TOP;
                    bp._arrowSide = St.Side.TOP;
                    this._dateMenu.menu._arrowSide = St.Side.TOP;
                    bp.setPosition(this._dateMenu.menu.sourceActor, this._dateMenu.menu._arrowAlignment);
                }
            }
            if (this._quickSettings) {
                this._quickSettings.container.remove_style_class_name('left-panel-status');
                this._quickSettings.container.set_style(null);
                for (const c of this._quickSettings.container.get_constraints())
                    this._quickSettings.container.remove_constraint(c);
                if (this._indicatorChildren) {
                    this._quickSettings._indicators.remove_all_children();
                    for (const child of this._indicatorChildren) {
                        child.show();
                        this._quickSettings._indicators.add_child(child);
                    }
                    this._indicatorChildren = null;
                }
                if (this._quickSettings._system)
                    this._quickSettings._system.vertical = false;
                this._quickSettings._indicators.vertical = false;
                if (this._originalIndicatorsLayout) {
                    this._quickSettings._indicators.layout_manager =
                        this._originalIndicatorsLayout;
                    this._originalIndicatorsLayout = null;
                }
                if (this._quickSettings.menu) {
                    const bp = this._quickSettings.menu._boxPointer;
                    bp._userArrowSide = St.Side.TOP;
                    bp._arrowSide = St.Side.TOP;
                    this._quickSettings.menu._arrowSide = St.Side.TOP;
                    bp.setPosition(this._quickSettings.menu.sourceActor, this._quickSettings.menu._arrowAlignment);
                }
            }

            if (this._dockSettings) {
                if (this._dockSettingsId)
                    this._dockSettings.disconnect(this._dockSettingsId);
                this._dockSettings.run_dispose();
                this._dockSettings = null;
            }

            for (const s of this._saved) {
                if (!s.widget) continue;
                const p = s.widget.get_parent();
                if (p) p.remove_child(s.widget);
                s.parent.insert_child_at_index(s.widget, s.index);
            }
            this._saved = [];

            Main.panel.show();

            if (this._originalUpdatePanel) {
                Main.panel._updatePanel = this._originalUpdatePanel;
                this._originalUpdatePanel = null;
            }
        } catch (e) {
            logError(e, 'leftpanel disable');
        }
    }

    _saveWidget(widget) {
        if (!widget) return;
        const parent = widget.get_parent();
        if (!parent) return;
        const children = parent.get_children();
        const index = children.indexOf(widget);
        if (index === -1) return;
        this._saved.push({widget, parent, index});
    }

    _removeFromParent(widget) {
        if (!widget) return;
        const parent = widget.get_parent();
        if (parent) parent.remove_child(widget);
    }
}
