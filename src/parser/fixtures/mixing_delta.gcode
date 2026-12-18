;Generated with Grasshopper - Delta Path / Delta Export (test fixture)
;MACHINE: Delta clay (Duet 2, RRF 2.05), per-move extruder values E0:E1:E2 (M83)
;MODE: mixing (mix = share of B)
;NOZZLE: 10.0  LAYER: 4.0  FIRST_LAYER: 2.0  E: 2.4  F: 600.0  E/mm: 10.0  E0_SPEED: 100%
;MIX_DELAY: 50 E0 (~5 mm look-ahead)
;E0: 400  E1(A): 250  E2(B): 150
;Material B: Red clay
G21
G90
M83
T0
M567 P0 E1:1:1
G0 F1200 X0 Y0 Z2
;all A, 10 mm
G1 F600 X10 Y0 Z2 E100:100:0
;half and half, 10 mm
G1 X20 Y0 Z2 E100:50:50
;all B, 10 mm arc (half circle, radius 10/pi)
G2 X20 Y6.3662 Z2 I0 J3.1831 E100:0:100
;back to A
G1 X10 Y6.3662 Z2 E100:100:0
G0 X10 Y6.3662 Z12
M567 P0 E1:0:0
