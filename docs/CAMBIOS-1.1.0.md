# LimpiaPc-MX 1.1.0

## Nuevo aspecto «Nocturno» (tema oscuro y claro)
- Grafito en relieve suave: tarjetas, botones y barra lateral salen del fondo y se hunden al pulsar.
- Luz violeta en lo activo: sección elegida, botones principales, pestañas e interruptores con perilla luminosa.
- Iconos en círculos con su color como brillo; las esferas de cada módulo también.
- **Panel de salud con esferas tipo termostato**: Procesador, Memoria, Disco, Red o Batería y el estado general se muestran en un círculo con arco violeta y perilla.
- Variante clara (gris perla) con los mismos acentos. Se cambia en *Configuración → Tema*.

## Nuevo: monitor de ventilador y temperatura (Panel de salud)
- Esfera con la temperatura del procesador y la máxima registrada.
- Cada ventilador con sus RPM, su potencia (cuando el equipo la publica) y un icono que gira según la velocidad.
- Gráfica de temperatura de los últimos 3 minutos y lista de sensores (núcleos, chipset, NVMe…).
- Alertas: «Ventilador detenido» si un ventilador marca 0 RPM con el procesador caliente, y aviso si el sistema limita el procesador por calor.
- De dónde salen los datos:
  - **Linux:** `/sys/class/hwmon` (con `lm-sensors` aparecen más sensores).
  - **Windows:** si LibreHardwareMonitor está abierto se leen todos sus ventiladores y temperaturas; si no, lo que publique Windows.
  - **macOS:** temperatura cuando el sensor está disponible y el estado térmico del sistema. macOS no deja leer la velocidad del ventilador sin un ayudante con permisos.
