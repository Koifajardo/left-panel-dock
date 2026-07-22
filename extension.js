import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import St from 'gi://St';

export default class LeftPanelExtension extends Extension {
    enable() {
        this._saved = [];
        this._retryId = 0;
        this._clockTimerId = 0;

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

        this._addToDock();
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
        const dockIconSize = dash.iconSize;

        const indicatorLabel = qs._indicators.get_first_child();
        if (indicatorLabel)
            indicatorLabel.hide();

        qs.container.add_style_class_name('left-panel-status');
        qs.container.x_expand = true;
        qs.x_expand = true;
        this._originalIndicatorsLayout = qs._indicators.layout_manager;
        qs._indicators.layout_manager = new Clutter.FlowLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            homogeneous: false,
            column_spacing: 4,
            row_spacing: 4,
        });
        qs._indicators.x_expand = true;
        qs._indicators.y_expand = true;
        qs._indicators.x_align = Clutter.ActorAlign.CENTER;
        qs._indicators.add_style_class_name('left-panel-indicators');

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

        const oldMenu = dm.menu;
        const newMenu = new PopupMenu.PopupMenu(dm, 0.5, St.Side.RIGHT, 0);
        if (oldMenu) {
            const children = oldMenu.box.get_children();
            for (const child of children) {
                oldMenu.box.remove_child(child);
                newMenu.box.add_child(child);
            }
            dm.setMenu(newMenu);
        }
        this._oldDateMenu = oldMenu;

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

        const oldQsMenu = qs.menu;
        const newQsMenu = new PopupMenu.PopupMenu(qs, 0.5, St.Side.RIGHT, 0);
        if (oldQsMenu) {
            const qsChildren = oldQsMenu.box.get_children();
            for (const child of qsChildren) {
                oldQsMenu.box.remove_child(child);
                newQsMenu.box.add_child(child);
            }
            qs.setMenu(newQsMenu);
        }
        this._oldQsMenu = oldQsMenu;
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
                const cur = this._dateMenu.menu;
                const restored = new PopupMenu.PopupMenu(this._dateMenu, 0.5, St.Side.TOP, 0);
                const kids = cur.box.get_children();
                for (const k of kids) {
                    cur.box.remove_child(k);
                    restored.box.add_child(k);
                }
                this._dateMenu.setMenu(restored);
            }
        }
        if (this._quickSettings) {
            this._quickSettings.container.remove_style_class_name('left-panel-status');
            const indicatorLabel = this._quickSettings._indicators.get_first_child();
            if (indicatorLabel)
                indicatorLabel.show();
            this._quickSettings._indicators.vertical = false;
            if (this._originalIndicatorsLayout) {
                this._quickSettings._indicators.layout_manager =
                    this._originalIndicatorsLayout;
                this._originalIndicatorsLayout = null;
            }
            if (this._quickSettings.menu) {
                const cur = this._quickSettings.menu;
                const restored = new PopupMenu.PopupMenu(this._quickSettings, 0.0, St.Side.TOP, 0);
                const kids = cur.box.get_children();
                for (const k of kids) {
                    cur.box.remove_child(k);
                    restored.box.add_child(k);
                }
                this._quickSettings.setMenu(restored);
            }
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