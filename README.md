# Left Panel Dock

Extensión para GNOME Shell 46 que oculta la barra superior (top bar) e integra el reloj, los iconos de estado (WiFi, volumen, batería) y la fecha **dentro del dock de Ubuntu** (ubuntu-dock), en una barra vertical a la izquierda.

## Características

- Oculta la barra superior de GNOME Shell
- Mueve el reloj (fecha + hora) al dock de Ubuntu
- Mueve los indicadores de estado (WiFi, volumen, batería con porcentaje) al dock
- Reorganiza los iconos verticalmente para coincidir con la orientación del dock
- Compatible con ubuntu-dock (extensión del sistema)

## Requisitos

- GNOME Shell 46
- Extensión `ubuntu-dock@ubuntu.com` activa (incluida en Ubuntu)

## Instalación

### Manual

```bash
git clone https://github.com/Koifajardo/left-panel-dock.git
cp -r left-panel-dock/leftpanel@fajardo ~/.local/share/gnome-shell/extensions/
```

Reinicia GNOME Shell con `Alt+F2` → `r` → `Enter`, luego habilita la extensión:

```bash
gnome-extensions enable leftpanel@fajardo
```

### GNOME Extensions

Próximamente en extensions.gnome.org

## Cómo funciona

1. **Oculta la barra superior** con `Main.panel.hide()`
2. **Encuentra el dock** importando `docking.js` de ubuntu-dock y accediendo a `DockManager.getDefault().mainDock.dash`
3. **Reparenta los contenedores** de quickSettings y dateMenu hacia el `_boxContainer` del dock
4. **Reorganiza los indicadores** verticalmente (WiFi + volumen en una fila, batería debajo)
5. **Crea el reloj** con fecha y hora apiladas verticalmente

La extensión reintenta hasta 120 segundos esperando que ubuntu-dock esté listo, para el caso de inicio de sesión donde el dock tarda en inicializarse.

## Estructura

```
leftpanel@fajardo/
├── extension.js      # Lógica principal
├── stylesheet.css     # Estilos de iconos y reloj
└── metadata.json     # Metadatos de la extensión
```

## Licencia

GPL-3.0