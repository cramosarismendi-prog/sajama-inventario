# Evidencias Aduaneras en Chino — 11 Maquinarias (Solo Entorno Local)

> **Uso exclusivo en entorno local (Firebase Emulators — `projectId: sajama-inventario`).**
> Esta carpeta está fuera de `frontend/dist` y `frontend/public`, por lo que nunca se empaqueta ni se despliega a producción (`sajama-inventario-b5b17`).

## Contenido (44 PDFs oficiales en chino)

Cada carpeta `MAQ-01` a `MAQ-11` contiene los **4 documentos de exportación/importación en idioma chino** con correspondencia exacta (**单单相符**) contra su ficha en el módulo **Maquinaria** y su expediente en **Aduana**:

1. `01_BL_*.pdf` — **海运提单 (Ocean Bill of Lading — COSCO SHIPPING)**
2. `02_Factura_*.pdf` — **商业发票 (Commercial Invoice)**
3. `03_PackingList_*.pdf` — **装箱单 (Packing List)**
4. `04_DIM_*.pdf` — **中华人民共和国海关出口货物报关单 (China Customs Export Declaration + Ref. DIM/Póliza)**

El cruce completo con tamaños de archivo y referencias está registrado en [correspondencia-11-maquinarias.json](./correspondencia-11-maquinarias.json).

## Tabla de Correspondencia 1:1 (Maquinaria ↔ Aduana)

| Código | Empresa | Maquinaria | Modelo | Chasis / VIN | N° Póliza / DIM | B/L y Contenedor | Valor USD |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | --: |
| `MAQ-01` | SAJAMA S.R.L. | Excavadora Hidráulica XCMG (徐工液压履带式挖掘机) | `XE215DA` | `XUG0215DVPB014821` | `DIM-2026-401-00101` | `COSU6391842101 / MSKU40FR101` | 88,500 |
| `MAQ-02` | SAJAMA S.R.L. | Volqueta SINOTRUK HOWO 6x4 (中国重汽豪沃6x4自卸车) | `ZZ3257N3847A` | `LZZ5ELNB9PN482910` | `DIM-2026-401-00102` | `COSU6391842102 / RORO-TJ-202` | 62,000 |
| `MAQ-03` | SAJAMA S.R.L. | Pala Cargadora Frontal SDLG (山东临工轮式装载机) | `L956F` | `VLG0956FEPN031405` | `DIM-2026-401-00103` | `COSU6391842103 / TCNU40FR303` | 54,800 |
| `MAQ-04` | RUNXINCORP S.R.L. | Excavadora SANY Oruga (三一重工履带式挖掘机) | `SY365H` | `SY0365HCB26089114` | `DIM-2026-401-00104` | `COSU6391842104 / CMAU40FR404` | 142,000 |
| `MAQ-05` | RUNXINCORP S.R.L. | Volqueta SHACMAN F3000 8x4 (陕汽德龙F3000 8x4自卸车) | `SX3318DT366` | `LZGJL5T48PX077312` | `DIM-2026-401-00105` | `COSU6391842105 / RORO-QD-505` | 74,500 |
| `MAQ-06` | RUNXINCORP S.R.L. | Retroexcavadora LIUGONG 4x4 (柳工4x4两头忙挖掘装载机) | `CLG777A` | `LGC777A0XPB519044` | `DIM-2026-401-00106` | `COSU6391842106 / OOLU40OT606` | 48,900 |
| `MAQ-07` | GOLDEN SHIELD S.R.L. | Tractor Oruga SHANTUI (山推履带式推土机) | `SD22` | `ST0220D24PB092188` | `DIM-2026-401-00107` | `COSU6391842107 / HLXU40FR707` | 118,000 |
| `MAQ-08` | GOLDEN SHIELD S.R.L. | Motoniveladora XCMG (徐工矿用平地机) | `GR1805` | `XUG1805GVPB044672` | `DIM-2026-401-00108` | `COSU6391842108 / RORO-SH-808` | 96,400 |
| `MAQ-09` | EMPRESA JIM ALEX | Rodillo Compactador LONKING (龙工单钢轮振动压路机) | `CDM514B` | `LKG514B0LPB620391` | `DIM-2026-401-00109` | `COSU6391842109 / MSCU40OT909` | 46,200 |
| `MAQ-10` | EMPRESA JIM ALEX | Volqueta SINOTRUK HOWO TX 6x4 (重汽豪沃TX 6x4自卸车) | `ZZ3257V3847E` | `LZZ5ELVB4PN613507` | `DIM-2026-401-00110` | `COSU6391842110 / RORO-TJ-110` | 68,500 |
| `MAQ-11` | SUPERCADENA | Cargadora Frontal LIUGONG (柳工856H MAX轮式装载机) | `856H MAX` | `LGC856H9XPB782219` | `DIM-2026-401-00111` | `COSU6391842111 / COSU40FR111` | 64,000 |

## Cómo descargar y ejecutar en otro equipo (VS Code — Solo Local)

Si el otro equipo ya tiene el proyecto clonado:

1. Abrir el proyecto en **Visual Studio Code** y abrir la terminal integrada (`Ctrl + ñ` o `Ctrl + \``).
2. Descargar las últimas actualizaciones desde GitHub:
   ```powershell
   git pull origin master
   ```
3. Cargar automáticamente en el **Emulador Local** todos los módulos correlacionados (**11 Maquinarias**, **11 expedientes de Aduana con 44 PDFs chinos**, **10 Equipos**, **Abastecimiento**, **260 ítems de Inventario**, **12 Órdenes de Entrada**, **18 Órdenes de Salida** para **Reportes / Lista Maestra / Consultas** y las **4 capas de Kardex Contable**):
   ```powershell
   npm run seed:evidencias
   ```
4. Levantar el entorno local en **2 terminales de VS Code**:
   - **Terminal 1 (Emuladores Locales)**: `npm run emulators`
   - **Terminal 2 (Frontend Local)**: `npm run dev`
5. Abrir `http://localhost:3000` e iniciar sesión con cualquiera de los **5 usuarios locales de demostración RBAC** (sin usar Administrador / Super Admin):

| # | Usuario (Nombre) | Correo | Contraseña | Rol | Qué demuestra en RBAC |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | Lic. Valeria Mendoza | `gerencia@sajama.com` | `gerencia123` | `gerencia` | Acceso ejecutivo: ve **Auditoría**, **Usuarios** (solo lectura), **Reportes**, **Lista Maestra** y **Kardex** (solo lectura); gestiona **Maquinaria**, **Equipos**, **Abastecimiento** (sin eliminar) y **Aduana** (sin eliminar); bloqueado para crear/editar usuarios o seguridad. |
| 2 | Carlos Mamani | `almacenero@sajama.com` | `almacen123` | `almacenero` | Operación de almacén: crea/edita **Inventario** (260 ítems), **Compras**, **Órdenes**, **Aduana**, **Equipos** y **Abastecimiento**, y gestiona **Maquinaria**; sin acceso a **Usuarios**, **Auditoría** ni **Kardex**. |
| 3 | Hugo Salinas | `taller@sajama.com` | `taller123` | `taller` | Operativo restringido: solo lectura en **Inventario**, **Consultas** y **Equipos**; solo puede **crear** Órdenes de Salida y despachos en **Abastecimiento** (sin editar ni eliminar); bloqueado en **Aduana**, **Maquinaria**, **Kardex**, **Usuarios** y **Auditoría**. |
| 4 | Sofía Paredes | `aduanas@sajama.com` | `aduanas123` | `aduanas` | Especialista de aduanas: control total (`ver/crear/editar/eliminar`) en **Aduana** (11 expedientes con 44 PDFs chinos); **solo lectura** en **Maquinaria**, **Equipos**, **Inventario** y **Abastecimiento**; bloqueado para modificar maquinaria o emitir órdenes. |
| 5 | Lic. Mariana Torrez | `contabilidad@sajama.com` | `contabilidad123` | `contabilidad` | **Acceso completo a Kardex Contable (4 capas)**: Catálogo Valorado (260 ítems), Libro Diario (60 asientos CPP), Cierres Mensuales (`2026-09`, `2026-10`, `2026-11` cerrados + `2026-12` abierto) y Conciliaciones Físicas (4 actas); además ve **Reportes**, **Inventario**, **Compras** y **Abastecimiento**. Bloqueada para reabrir periodos cerrados (solo Admin), tocar seguridad o editar Maquinaria. |

> Si alguna vez modificas `firebase/local-data/catalogo-11-maquinarias.json` y deseas regenerar los PDFs/PNGs desde cero, ejecuta `node firebase/generar-evidencias-china.mjs` (requiere Microsoft Edge o Chrome). Para solo cargar los archivos ya incluidos en el repositorio no se necesita regenerarlos.
