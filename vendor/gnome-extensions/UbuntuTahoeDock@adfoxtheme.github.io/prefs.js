import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class UbuntuTahoeDockPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'Cài đặt UbuntuTahoe Dock',
            icon_name: 'preferences-desktop-display-symbolic',
        });
        window.add(page);

        // Group 1: Chế độ hiển thị & Ẩn hiện
        const behaviorGroup = new Adw.PreferencesGroup({
            title: 'Chế độ hiển thị Dock',
            description: 'Tùy chỉnh hành vi ẩn hoặc giữ cố định thanh Dock trên màn hình',
        });
        page.add(behaviorGroup);

        const hideModeModel = new Gtk.StringList({
            strings: [
                'Ẩn khi ứng dụng full',
                'Luôn ẩn',
                'Luôn hiển thị',
            ],
        });

        const hideModeRow = new Adw.ComboRow({
            title: 'Hành vi thanh Dock',
            subtitle: 'Chọn cách thanh Dock xuất hiện khi làm việc với cửa sổ',
            model: hideModeModel,
        });
        behaviorGroup.add(hideModeRow);

        const getActiveModeIndex = () => {
            const dockFixed = settings.get_boolean('dock-fixed');
            const autohide = settings.get_boolean('autohide');
            const intellihide = settings.get_boolean('intellihide');
            const intellihideMode = settings.get_enum('intellihide-mode');

            if (dockFixed || (intellihide && intellihideMode === 3)) {
                return 2; // Luôn hiển thị (Nổi trên ứng dụng)
            } else if (autohide && intellihide) {
                return 0; // Ẩn khi ứng dụng full
            } else if (autohide && !intellihide) {
                return 1; // Luôn ẩn
            } else {
                return 0;
            }
        };

        const applyModeIndex = index => {
            if (index === 0) {
                // Ẩn khi ứng dụng full
                settings.set_boolean('dock-fixed', false);
                settings.set_boolean('autohide', true);
                settings.set_boolean('intellihide', true);
                settings.set_enum('intellihide-mode', 2); // MAXIMIZED_WINDOWS
            } else if (index === 1) {
                // Luôn ẩn
                settings.set_boolean('dock-fixed', false);
                settings.set_boolean('autohide', true);
                settings.set_boolean('intellihide', false);
            } else if (index === 2) {
                // Luôn hiển thị nổi trên ứng dụng (không làm co cửa sổ hay để khoảng trống bên dưới)
                settings.set_boolean('dock-fixed', false);
                settings.set_boolean('autohide', true);
                settings.set_boolean('intellihide', true);
                settings.set_enum('intellihide-mode', 3); // ALWAYS_ON_TOP
            }
        };

        let updating = false;
        hideModeRow.selected = getActiveModeIndex();

        hideModeRow.connect('notify::selected', () => {
            if (updating) return;
            updating = true;
            applyModeIndex(hideModeRow.selected);
            updating = false;
        });

        const updateRow = () => {
            if (updating) return;
            updating = true;
            hideModeRow.selected = getActiveModeIndex();
            updating = false;
        };

        settings.connect('changed::dock-fixed', updateRow);
        settings.connect('changed::autohide', updateRow);
        settings.connect('changed::intellihide', updateRow);
        settings.connect('changed::intellihide-mode', updateRow);

        // Group 2: Kích thước Dock
        const group = new Adw.PreferencesGroup({
            title: 'Kích thước Dock',
            description: 'Kéo thanh trượt qua lại để tùy chỉnh độ lớn biểu tượng trên thanh Dock',
        });
        page.add(group);

        const compactRow = new Adw.SwitchRow({
            title: 'Dock gọn với trạng thái hệ thống',
            subtitle: 'Đặt mạng, âm lượng, pin và ngày giờ ở cuối thanh Dock dưới màn hình',
        });
        settings.bind('compact-status-strip', compactRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(compactRow);
        const panelRow = new Adw.SwitchRow({
            title: 'Ẩn thanh GNOME phía trên',
            subtitle: 'Mở Cài đặt nhanh, lịch và thông báo từ thanh Dock',
        });
        settings.bind('hide-top-bar', panelRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(panelRow);
        const islandRow = new Adw.SwitchRow({
            title: 'Dynamic Island',
            subtitle: 'Điều khiển media, mở thông báo và Cài đặt nhanh, xem mức âm lượng hoặc độ sáng',
        });
        settings.bind('dynamic-island', islandRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(islandRow);

        const iconSizeRow = new Adw.ActionRow({
            title: 'Kích thước biểu tượng',
            subtitle: 'Mặc định chuẩn macOS Tahoe là 45px',
        });

        const scale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: new Gtk.Adjustment({
                lower: 24,
                upper: 96,
                step_increment: 1,
                page_increment: 5,
                value: settings.get_int('dash-max-icon-size') || 45,
            }),
            digits: 0,
            draw_value: true,
            hexpand: true,
            valign: Gtk.Align.CENTER,
        });

        scale.set_size_request(240, -1);

        scale.connect('value-changed', () => {
            const val = Math.round(scale.get_value());
            if (settings.get_int('dash-max-icon-size') !== val) {
                settings.set_int('dash-max-icon-size', val);
            }
        });

        settings.connect('changed::dash-max-icon-size', () => {
            const val = settings.get_int('dash-max-icon-size');
            if (scale.get_value() !== val) {
                scale.set_value(val);
            }
        });

        iconSizeRow.add_suffix(scale);
        group.add(iconSizeRow);

        // Group 3: Dynamic Island
        const islandGroup = new Adw.PreferencesGroup({
            title: 'Dynamic Island',
            description: 'Chọn những gì hiện trên island. Tắt mục nào thì mục đó dùng cách hiển thị mặc định của GNOME',
        });
        page.add(islandGroup);
        const addSwitch = (key, title, subtitle) => {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            islandGroup.add(row);
        };
        addSwitch('island-show-notifications', 'Thông báo ứng dụng', 'Hiện thông báo trên island thay cho banner mặc định');
        addSwitch('island-show-charger', 'Cắm / rút sạc', 'Hiện khi cắm hoặc rút bộ sạc');
        addSwitch('island-show-network', 'Kết nối mạng', 'Hiện tên Wi-Fi khi kết nối');
        addSwitch('island-show-low-battery', 'Cảnh báo pin yếu', 'Báo khi pin xuống 60%, 40%, 30% và 20%');
        addSwitch('island-show-levels', 'Âm lượng và độ sáng', 'Hiện thanh mức trên island thay cho OSD mặc định');
        addSwitch('island-show-bluetooth', 'Bluetooth', 'Hiện khi tai nghe (có dây hoặc không dây) hoặc thiết bị kết nối hoặc ngắt, kèm % pin');
        addSwitch('island-show-usb', 'USB (ổ đĩa, bàn phím, chuột...)', 'Hiện khi cắm hoặc rút thiết bị USB; với ổ đĩa, nhấn vào thông báo để tháo an toàn');
        addSwitch('island-show-keys', 'Caps Lock, Num Lock, Micro', 'Hiện biểu tượng ngắn khi bật hoặc tắt');
        addSwitch('island-show-privacy', 'Ghi màn hình, micro, camera', 'Hiện biểu tượng nhỏ khi đang ghi màn hình hoặc có ứng dụng dùng micro/camera');
        addSwitch('island-show-full-battery', 'Pin đầy', 'Báo khi pin đạt mức bên dưới lúc đang sạc');
        addSwitch('island-show-downloads', 'Tiến trình tải xuống', 'Hiện dung lượng và tốc độ khi trình duyệt đang tải file vào thư mục Tải xuống');
        addSwitch('island-show-calls', 'Cuộc gọi và họp', 'Hiện tên người gọi với nút Trả lời, Từ chối; có nút Tắt tiếng micro');
        const fullRow = new Adw.SpinRow({
            title: 'Mức báo pin đầy (%)',
            subtitle: 'Đặt 80 để nhắc rút sạc sớm, bảo vệ pin',
            adjustment: new Gtk.Adjustment({lower: 50, upper: 100, step_increment: 5, page_increment: 10}),
        });
        settings.bind('island-full-battery-level', fullRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        islandGroup.add(fullRow);
        const secondsRow = new Adw.SpinRow({
            title: 'Thời gian hiện thông báo',
            subtitle: 'Số giây island giữ thông báo trước khi thu lại',
            adjustment: new Gtk.Adjustment({lower: 2, upper: 15, step_increment: 1, page_increment: 1}),
        });
        settings.bind('island-notice-seconds', secondsRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        islandGroup.add(secondsRow);
    }
}
