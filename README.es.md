# Compilador AVR para el navegador

[English](README.md) · [Avisos de terceros](THIRD_PARTY.md)

Convierte un programa de Arduino Uno R3 a Intel HEX en un trabajador del navegador. La placa de destino usa un ATmega328P a 16 MHz. Puedes compilar fuera de CircuitRoom.

La herramienta incluye el compilador de C++, el ensamblador, el enlazador y el conversor de objetos en WebAssembly. Acepta una unidad de traducción y antepone `Arduino.h`. Define `setup()` y `loop()` y declara las funciones antes de usarlas. Se incluyen la variante Uno estándar y las bibliotecas Servo, SPI y Wire. Quedan fuera la generación automática de prototipos, la instalación de bibliotecas adicionales, la emulación y la carga del programa en una placa física.

## Construcción

Necesitas Bash, Python 3.10 o posterior, Node.js 22 o posterior, curl, shasum y Docker con contenedores Linux. Desde la raíz de la copia local, usa una carpeta de destino nueva.

```sh
WORK="$(mktemp -d)"
python3 prepare.py "$WORK/build"
bash "$WORK/build/build.sh"
```

[prepare.py](prepare.py) comprueba las ocho descargas contra [sources.lock](sources.lock) y conserva solo los [archivos seleccionados](arduino-files.txt) de ArduinoCore-avr y Servo. La carpeta nueva contiene la receta, los archivos necesarios, sus sumas en `build-inputs.lock` y el inventario `SHA256SUMS`. Si ya tienes las ocho descargas originales nombradas por su SHA-256, añade `--cache DIRECTORIO` al comando de preparación.

Docker necesita acceso a internet para preparar la imagen la primera vez. Los dos contenedores de compilación trabajan sin red y tienen un límite de 8 GiB cada uno. Para ejecutarlos en paralelo si hay suficiente memoria, usa `AVR_PARALLEL=1 bash "$WORK/build/build.sh"`. Consulta los registros `native.log` y `wasm.log`. La imagen base está fijada por su huella. Los paquetes de apt pueden cambiar entre construcciones.

La carpeta `$WORK/build/dist` contiene el trabajador `uno.worker.js`, el archivo comprimido `uno.bin` y el inventario `uno.json` con las sumas SHA-256.

## Probar Blink

Instala Playwright y Chromium en una carpeta temporal. La prueba usa los archivos locales e intercepta las solicitudes del navegador.

```sh
npm install --prefix "$WORK/test" --no-save @playwright/test
"$WORK/test/node_modules/.bin/playwright" install chromium
export NODE_PATH="$WORK/test/node_modules"
node check.mjs "$WORK/build/dist"
```

La primera prueba compila Blink, valida el archivo HEX y comprueba los diagnósticos y los límites de entrada. Para compilar tu propio programa, pasa un archivo adicional.

```sh
node check.mjs "$WORK/build/dist" mi-programa.ino > mi-programa.hex
```

El límite de entrada es 16 384 bytes en UTF-8 sin caracteres NUL. El enlazador comprueba 32 256 bytes para el programa y 2 048 bytes de SRAM estática. La memoria que consumen la pila y las asignaciones dinámicas depende del programa. La [interfaz del trabajador](README.md#worker-interface) admite una compilación por instancia.

## Validación

`python3 -B -m unittest -v test_sources` ejecuta las pruebas rápidas sin conexión. Para comprobar que se pueden sustituir las bibliotecas, recompílalas con un cambio de una instrucción y repite el enlace. La prueba usa el mismo programa de entrada en cada comparación.

```sh
bash rebuild-libraries.sh "$WORK/build" "$WORK/changed"
node test-relink.mjs "$WORK/build" "$WORK/changed"
```

Consulta los [avisos de terceros](THIRD_PARTY.md) para generar el inventario de licencias y verificar la procedencia de los objetos de biblioteca antes de considerar una distribución de binarios.

Arduino y Arduino Uno son marcas de sus respectivos titulares. [CircuitRoom](https://circuitroom.io) mantiene este proyecto independiente.
