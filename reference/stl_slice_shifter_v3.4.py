# stl_slice_shifter_v3.4.py
import sys
import os
import traceback
import warnings
import numpy as np
import pyvista as pv
import vtk
from pyvistaqt import QtInteractor
from PyQt5.QtWidgets import (
    QApplication, QMainWindow, QWidget, QVBoxLayout, QHBoxLayout,
    QPushButton, QLabel, QSpinBox, QDoubleSpinBox, QFileDialog,
    QGroupBox, QListWidget, QMessageBox, QCheckBox, QFormLayout,
    QScrollArea, QColorDialog, QGridLayout, QDialog, QSlider, QComboBox,
    QSplitter
)
from PyQt5.QtGui import QColor, QFont
from PyQt5.QtCore import Qt, QObject, QEvent, QTimer

warnings.filterwarnings("ignore", category=DeprecationWarning)
warnings.filterwarnings("ignore", category=FutureWarning)

# ================= 現代極簡設計 QSS =================
MODERN_QSS = """
QMainWindow { background-color: #121212; color: #E0E0E0; font-family: "Segoe UI", "Microsoft JhengHei", sans-serif; }
QWidget { font-family: "Segoe UI", "Microsoft JhengHei", sans-serif; font-size: 13px; color: #E0E0E0; }
QScrollArea { border: none; background-color: #121212; }
QGroupBox { 
    font-size: 14px; font-weight: bold; border: 1px solid #2A2A2A; 
    border-radius: 8px; margin-top: 18px; padding-top: 15px; padding-bottom: 10px; background-color: #1A1A1A; 
}
QGroupBox::title { subcontrol-origin: margin; left: 15px; top: -8px; color: #00ADB5; background-color: #121212; padding: 0 8px; }
QPushButton { 
    background-color: #2D2D2D; border: none; border-radius: 6px; padding: 8px 12px; font-weight: bold; color: #FFFFFF;
}
QPushButton:hover { background-color: #3D3D3D; }
QPushButton:pressed { background-color: #555555; }
QPushButton#Primary { background-color: #00ADB5; color: #121212; }
QPushButton#Primary:hover { background-color: #00C6CF; }
QPushButton#Success { background-color: #4CAF50; color: #FFFFFF; }
QPushButton#Success:hover { background-color: #66BB6A; }
QPushButton#Warning { background-color: #FF9800; color: #FFFFFF; }
QPushButton#Warning:hover { background-color: #FFB74D; }
QSpinBox, QDoubleSpinBox, QComboBox { 
    background-color: #252525; border: 1px solid #333333; border-radius: 4px; padding: 5px; color: #FFFFFF; 
}
QSpinBox:focus, QDoubleSpinBox:focus, QComboBox:focus { border: 1px solid #00ADB5; }
QListWidget { background-color: #181818; border: 1px solid #2A2A2A; border-radius: 6px; padding: 5px; outline: none; }
QListWidget::item:selected { background-color: #00ADB5; color: #121212; border-radius: 3px; }
QLabel { color: #CCCCCC; }
QCheckBox { spacing: 8px; }
QCheckBox::indicator { width: 16px; height: 16px; border-radius: 3px; border: 1px solid #555; background-color: #252525; }
QCheckBox::indicator:checked { background-color: #00ADB5; border: 1px solid #00ADB5; }
QSplitter::handle { background-color: #2A2A2A; width: 4px; margin: 0 2px; border-radius: 2px; }
"""

# ================= 環境依賴強制檢測 =================
MISSING_DEPS = []
try:
    import trimesh
    from trimesh.creation import triangulate_polygon
except ImportError:
    MISSING_DEPS.append("trimesh")
try:
    import rtree
except ImportError:
    MISSING_DEPS.append("rtree (極重要：缺少將導致破面與嚴重卡頓)")
try:
    import networkx
except ImportError:
    MISSING_DEPS.append("networkx")

# CUDA 檢測
try:
    import cupy as cp
    HAS_CUDA = True
except ImportError:
    HAS_CUDA = False

# ================= 網格簡化互動視窗 =================
class SimplifyDialog(QDialog):
    def __init__(self, trimesh_obj, parent=None):
        super().__init__(parent)
        self.setWindowTitle("模型網格簡化")
        self.setFixedSize(650, 500)
        self.setStyleSheet(MODERN_QSS)
        self.original_faces = len(trimesh_obj.faces)
        
        layout = QVBoxLayout(self)
        self.lbl_info = QLabel(
            f"<b><span style='color:#FF9800;'>偵測到模型高達 {self.original_faces:,} 個三角面！</span></b><br>"
            "為確保切割引擎流暢運作，建議在此進行減面預覽。<br>"
            "（0% 代表保留原始畫質，不作變更）"
        )
        self.lbl_info.setWordWrap(True)
        layout.addWidget(self.lbl_info)
        
        self.plotter = QtInteractor(self)
        self.plotter.set_background("#181818")
        
        try:
            self.plotter.iren.SetDesiredUpdateRate(30.0)
        except AttributeError:
            pass

        try:
            self.plotter.add_camera_orientation_widget()
        except AttributeError:
            self.plotter.add_axes(interactive=True)
            
        layout.addWidget(self.plotter.interactor, stretch=1)
        
        pv_faces = np.hstack([np.full((self.original_faces, 1), 3, dtype=np.int64), trimesh_obj.faces]).ravel()
        pv_mesh = pv.PolyData(trimesh_obj.vertices, pv_faces)
        self.plotter.add_mesh(pv_mesh, color="#c2bbb0", show_edges=False)
        self.plotter.reset_camera()
        
        self.slider = QSlider(Qt.Horizontal)
        self.slider.setRange(0, 99)
        self.slider.setValue(0)
        self.slider.valueChanged.connect(self.update_label)
        layout.addWidget(self.slider)
        
        self.lbl_target = QLabel(f"預估精簡後面數: <b>{self.original_faces:,}</b> 面 (減少 0%)")
        self.lbl_target.setStyleSheet("color: #00ADB5; font-weight: bold; font-size: 14px;")
        layout.addWidget(self.lbl_target)
        
        btn_layout = QHBoxLayout()
        self.btn_ok = QPushButton("確認並匯入")
        self.btn_ok.setObjectName("Primary")
        self.btn_ok.clicked.connect(self.accept)
        btn_layout.addStretch()
        btn_layout.addWidget(self.btn_ok)
        layout.addLayout(btn_layout)
        
    def update_label(self, val):
        target = int(self.original_faces * (1.0 - val / 100.0))
        self.lbl_target.setText(f"預估精簡後面數: <b>{target:,}</b> 面 (減少 {val}%)")
        
    def get_reduction(self):
        return self.slider.value() / 100.0

# ================= 滑鼠事件過濾 =================
class MiddleClickFilter(QObject):
    def __init__(self, plotter, parent=None):
        super().__init__(parent)
        self.plotter = plotter

    def eventFilter(self, obj, event):
        if event.type() == QEvent.MouseButtonDblClick and event.button() == Qt.MiddleButton:
            if self.plotter.bounds:
                self.plotter.reset_camera(bounds=self.plotter.bounds)
                self.plotter.view_isometric()
                self.plotter.render()
            return True
        return False

# ================= 主程式 =================
class STLSliceShifterApp(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("STL 階梯錯位切片工具 v3.4 (CUDA 加速引擎版)")
        self.resize(1450, 920)
        self.setStyleSheet(MODERN_QSS)

        self.raw_mesh = None
        self.slice_cache = []
        self.shift_rules = []
        self.is_picking_mode = False

        self.color_bg = "#181818"
        self.color_grid = "#333333"
        self.color_odd = "#dfd9d0"
        self.color_even = "#8b857c"

        self._init_ui()

    def _lock_numeric_input(self, *widgets):
        for w in widgets:
            w.setAttribute(Qt.WA_InputMethodEnabled, False)
            w.setKeyboardTracking(False)

    def _init_ui(self):
        main_widget = QWidget()
        self.setCentralWidget(main_widget)
        
        main_layout = QHBoxLayout(main_widget)
        main_layout.setContentsMargins(10, 10, 10, 10)
        self.splitter = QSplitter(Qt.Horizontal)
        main_layout.addWidget(self.splitter)

        # ================= 左側控制面板 =================
        scroll_area = QScrollArea()
        scroll_area.setWidgetResizable(True)
        scroll_area.setMinimumWidth(550) 
        
        ctrl_panel = QWidget()
        ctrl_layout = QVBoxLayout(ctrl_panel)
        ctrl_layout.setContentsMargins(10, 10, 25, 10)

        # 1. 檔案與切片設定
        grp_file = QGroupBox("檔案載入與引擎設定")
        layout_file = QFormLayout()
        layout_file.setFieldGrowthPolicy(QFormLayout.ExpandingFieldsGrow)

        grid_load = QGridLayout()
        self.btn_load = QPushButton("📂 匯入模型")
        self.btn_demo_cyl = QPushButton("圓柱半球")
        self.btn_demo_box = QPushButton("長方柱")
        self.btn_demo_frustum = QPushButton("梯形台")
        
        self.btn_load.setObjectName("Primary")
        
        grid_load.addWidget(self.btn_load, 0, 0)
        grid_load.addWidget(self.btn_demo_cyl, 0, 1)
        grid_load.addWidget(self.btn_demo_box, 1, 0)
        grid_load.addWidget(self.btn_demo_frustum, 1, 1)
            
        self.btn_load.clicked.connect(self.load_stl)
        self.btn_demo_cyl.clicked.connect(self.load_demo_cyl_hemi)
        self.btn_demo_box.clicked.connect(self.load_demo_box)
        self.btn_demo_frustum.clicked.connect(self.load_demo_frustum)
        
        layout_file.addRow(grid_load)

        self.lbl_info = QLabel("尚未載入模型")
        self.lbl_info.setWordWrap(True)
        self.lbl_info.setStyleSheet("color: #00ADB5;")
        layout_file.addRow(self.lbl_info)

        self.btn_place_on_face = QPushButton("🎯 啟動貼地模式 (點選模型底面)")
        self.btn_place_on_face.setObjectName("Warning")
        self.btn_place_on_face.clicked.connect(self.toggle_place_on_face)
        layout_file.addRow(self.btn_place_on_face)

        self.combo_engine = QComboBox()
        self.combo_engine.addItems([
            "💎 真 3D (完美曲率 + 2D暴力加蓋)",
            "🚀 2.5D (等高線階梯層紋 / 列印專用)",
            "⚡ CUDA GPU 加速 (真 3D + 矩陣運算卸載)"
        ])
        layout_file.addRow("切片引擎:", self.combo_engine)

        self.spin_slices = QSpinBox()
        self.spin_slices.setRange(2, 5000)
        self.spin_slices.setValue(10)
        layout_file.addRow("總切片次數:", self.spin_slices)

        self.spin_overlap = QDoubleSpinBox()
        self.spin_overlap.setRange(0.0, 0.5)
        self.spin_overlap.setSingleStep(0.01)
        self.spin_overlap.setDecimals(3)
        self.spin_overlap.setValue(0.00)
        layout_file.addRow("層間重疊 (mm):", self.spin_overlap)

        self.btn_slice = QPushButton("🔪 重新執行切片計算")
        self.btn_slice.setObjectName("Success")
        self.btn_slice.clicked.connect(self.generate_slices)
        layout_file.addRow(self.btn_slice)

        grp_file.setLayout(layout_file)
        ctrl_layout.addWidget(grp_file)

        # 2. 區間設定
        grp_shift = QGroupBox("區間規則修改器")
        layout_shift = QFormLayout()
        layout_shift.setFieldGrowthPolicy(QFormLayout.ExpandingFieldsGrow)

        self.spin_start = QSpinBox()
        self.spin_start.setRange(1, 5000)
        self.spin_start.setValue(1)
        
        self.spin_end = QSpinBox()
        self.spin_end.setRange(1, 5000)
        self.spin_end.setValue(10)
        
        range_layout = QHBoxLayout()
        range_layout.addWidget(QLabel("從"))
        range_layout.addWidget(self.spin_start)
        range_layout.addWidget(QLabel("到"))
        range_layout.addWidget(self.spin_end)
        range_layout.addWidget(QLabel("層"))
        layout_shift.addRow("作用區間:", range_layout)

        layout_shift.addRow(QLabel("<b>【線性平移】</b>"), QLabel(""))
        self.spin_fb_cm = QDoubleSpinBox()
        self.spin_fb_cm.setRange(-50.0, 50.0)
        self.spin_fb_cm.setDecimals(4)
        self.spin_fb_cm.setSingleStep(0.01)
        self.spin_fb_cm.setValue(0.00)
        layout_shift.addRow("前後遞進 (cm):", self.spin_fb_cm)

        self.spin_lr_cm = QDoubleSpinBox()
        self.spin_lr_cm.setRange(-50.0, 50.0)
        self.spin_lr_cm.setDecimals(4)
        self.spin_lr_cm.setSingleStep(0.01)
        self.spin_lr_cm.setValue(0.00)
        layout_shift.addRow("左右遞進 (cm):", self.spin_lr_cm)

        layout_shift.addRow(QLabel("<b>【螺旋軌跡】 (自訂旋轉中心)</b>"), QLabel(""))
        
        self.spin_spiral_cx = QDoubleSpinBox()
        self.spin_spiral_cx.setRange(-500.0, 500.0)
        self.spin_spiral_cx.setDecimals(2)
        self.spin_spiral_cx.setSingleStep(0.5)
        self.spin_spiral_cx.setValue(0.0)
        layout_shift.addRow("螺旋中心 X (cm):", self.spin_spiral_cx)
        
        self.spin_spiral_cy = QDoubleSpinBox()
        self.spin_spiral_cy.setRange(-500.0, 500.0)
        self.spin_spiral_cy.setDecimals(2)
        self.spin_spiral_cy.setSingleStep(0.5)
        self.spin_spiral_cy.setValue(2.0)
        layout_shift.addRow("螺旋中心 Y (cm):", self.spin_spiral_cy)

        self.spin_spiral_dth = QDoubleSpinBox()
        self.spin_spiral_dth.setRange(-180.0, 180.0)
        self.spin_spiral_dth.setDecimals(2)
        self.spin_spiral_dth.setSingleStep(1.0)
        self.spin_spiral_dth.setValue(5.0)
        layout_shift.addRow("每層旋轉角 (度):", self.spin_spiral_dth)

        self.chk_keep_ori = QCheckBox("✔ 模型僅平移，保持原始朝向")
        self.chk_keep_ori.setChecked(True)
        self.chk_keep_ori.setStyleSheet("color: #00ADB5;")
        self.chk_keep_ori.stateChanged.connect(self.on_live_param_change)
        layout_shift.addRow(self.chk_keep_ori)

        self.spin_mesh_dth = QDoubleSpinBox()
        self.spin_mesh_dth.setRange(-180.0, 180.0)
        self.spin_mesh_dth.setDecimals(2)
        self.spin_mesh_dth.setSingleStep(0.5)
        self.spin_mesh_dth.setValue(0.0)
        layout_shift.addRow("額外自轉 (度):", self.spin_mesh_dth)

        self.chk_carry = QCheckBox("結束層之後，保持累積偏移與旋轉")
        self.chk_carry.setChecked(True)
        self.chk_carry.stateChanged.connect(self.update_slice_transforms)
        layout_shift.addRow(self.chk_carry)

        btn_rule_layout = QHBoxLayout()
        self.btn_add_rule = QPushButton("➕ 新增規則")
        self.btn_add_rule.clicked.connect(self.add_rule)
        self.btn_del_rule = QPushButton("🗑️ 刪除規則")
        self.btn_del_rule.clicked.connect(self.remove_selected_rule)
        btn_rule_layout.addWidget(self.btn_add_rule)
        btn_rule_layout.addWidget(self.btn_del_rule)
        layout_shift.addRow(btn_rule_layout)

        self.list_rules = QListWidget()
        self.list_rules.setMinimumHeight(120)
        self.list_rules.currentRowChanged.connect(self.on_select_rule)
        layout_shift.addRow(self.list_rules)

        grp_shift.setLayout(layout_shift)
        ctrl_layout.addWidget(grp_shift)
        
        # 3. 匯出
        self.btn_export = QPushButton("💾 合併匯出最終 STL 檔案")
        self.btn_export.setMinimumHeight(44)
        self.btn_export.setObjectName("Primary")
        self.btn_export.clicked.connect(self.export_stl)
        ctrl_layout.addWidget(self.btn_export)

        scroll_area.setWidget(ctrl_panel)
        self.splitter.addWidget(scroll_area)

        self._lock_numeric_input(
            self.spin_slices, self.spin_overlap, self.spin_start, self.spin_end,
            self.spin_fb_cm, self.spin_lr_cm, self.spin_spiral_cx, self.spin_spiral_cy,
            self.spin_spiral_dth, self.spin_mesh_dth
        )

        self.spin_start.valueChanged.connect(self.on_live_param_change)
        self.spin_end.valueChanged.connect(self.on_live_param_change)
        self.spin_fb_cm.valueChanged.connect(self.on_live_param_change)
        self.spin_lr_cm.valueChanged.connect(self.on_live_param_change)
        self.spin_spiral_cx.valueChanged.connect(self.on_live_param_change)
        self.spin_spiral_cy.valueChanged.connect(self.on_live_param_change)
        self.spin_spiral_dth.valueChanged.connect(self.on_live_param_change)
        self.spin_mesh_dth.valueChanged.connect(self.on_live_param_change)

        # ================= 右側模型區塊 =================
        right_panel = QWidget()
        right_layout = QVBoxLayout(right_panel)
        right_layout.setContentsMargins(0, 0, 0, 0)
        
        self.plotter = QtInteractor(right_panel)
        self.plotter.set_background(self.color_bg)
        
        try:
            self.plotter.iren.SetDesiredUpdateRate(30.0) 
        except AttributeError:
            pass

        try:
            self.plotter.add_camera_orientation_widget()
        except AttributeError:
            pass
            
        self.plotter.show_grid(color=self.color_grid)
        right_layout.addWidget(self.plotter.interactor, stretch=1)
        
        self.mouse_filter = MiddleClickFilter(self.plotter)
        self.plotter.interactor.installEventFilter(self.mouse_filter)
        self.plotter.iren.add_observer("LeftButtonPressEvent", self._on_pick_click)
        
        grp_looks = QGroupBox("視窗外觀設定")
        layout_looks = QHBoxLayout()
        
        self.btn_bg_color = QPushButton("背景色")
        self.btn_bg_color.setStyleSheet(f"background-color: {self.color_bg}; border: 1px solid #444;")
        self.btn_bg_color.clicked.connect(lambda: self.pick_color('bg'))
        
        self.btn_grid_color = QPushButton("網格色")
        self.btn_grid_color.setStyleSheet(f"background-color: {self.color_grid}; border: 1px solid #444;")
        self.btn_grid_color.clicked.connect(lambda: self.pick_color('grid'))
        
        self.btn_odd_color = QPushButton("奇數層")
        self.btn_odd_color.setStyleSheet(f"background-color: {self.color_odd}; color: black;")
        self.btn_odd_color.clicked.connect(lambda: self.pick_color('odd'))
        
        self.btn_even_color = QPushButton("偶數層")
        self.btn_even_color.setStyleSheet(f"background-color: {self.color_even}; color: black;")
        self.btn_even_color.clicked.connect(lambda: self.pick_color('even'))
        
        self.chk_show_edges = QCheckBox("顯示模型邊線 (Show Edges)")
        self.chk_show_edges.setChecked(False)
        self.chk_show_edges.stateChanged.connect(self.update_edge_visibility)
        
        layout_looks.addWidget(self.btn_bg_color)
        layout_looks.addWidget(self.btn_grid_color)
        layout_looks.addWidget(self.btn_odd_color)
        layout_looks.addWidget(self.btn_even_color)
        layout_looks.addStretch()
        layout_looks.addWidget(self.chk_show_edges)
        
        grp_looks.setLayout(layout_looks)
        right_layout.addWidget(grp_looks, stretch=0)
        
        self.splitter.addWidget(right_panel)
        self.splitter.setSizes([550, 900])

    # --- 防呆環境檢查 ---
    def showEvent(self, event):
        super().showEvent(event)
        if MISSING_DEPS:
            msg = "<b><span style='color:#FF5252;'>偵測到系統缺少關鍵幾何運算套件！</span></b><br><br>"
            msg += "這會導致破面或運算極度緩慢。<br>"
            msg += "請關閉程式，打開終端機執行：<br><br>"
            msg += "<code>pip install " + " ".join([d.split()[0] for d in MISSING_DEPS]) + "</code><br><br>"
            msg += "缺少套件：<br>" + "<br>".join([f"- {d}" for d in MISSING_DEPS])
            QMessageBox.critical(self, "環境配置錯誤", msg)

    # --- 混合式加蓋核心算法 ---
    def _generate_cap(self, path_3d, face_down=False):
        if path_3d is None or len(path_3d.entities) == 0: return None
        try:
            try:
                planar, to_3d = path_3d.to_2D()
            except AttributeError:
                planar, to_3d = path_3d.to_planar()
                
            v_all, f_all = [], []
            current_v_count = 0
            
            for poly in planar.polygons_full:
                try:
                    v, f = triangulate_polygon(poly, engine='earcut')
                    if len(v) > 0 and len(f) > 0:
                        f_all.append(f + current_v_count)
                        v_all.extend(v)
                        current_v_count += len(v)
                except Exception:
                    pass
                    
            if not v_all: return None
            
            v_all = np.array(v_all)
            f_all = np.vstack(f_all)
            v_3d = np.column_stack((v_all, np.zeros(len(v_all))))
            
            cap_mesh = trimesh.Trimesh(vertices=v_3d, faces=f_all, process=False)
            cap_mesh.apply_transform(to_3d)
            if face_down: cap_mesh.faces = cap_mesh.faces[:, ::-1] 
            return cap_mesh
        except Exception:
            return None

    # --- 顏色與外觀 ---
    def pick_color(self, target):
        color = QColorDialog.getColor()
        if color.isValid():
            hex_color = color.name()
            txt_color = 'black' if color.lightness() > 128 else 'white'
            if target == 'bg':
                self.color_bg = hex_color
                self.btn_bg_color.setStyleSheet(f"background-color: {hex_color}; color: {txt_color}; border: 1px solid #444;")
                self.plotter.set_background(self.color_bg)
            elif target == 'grid':
                self.color_grid = hex_color
                self.btn_grid_color.setStyleSheet(f"background-color: {hex_color}; color: {txt_color}; border: 1px solid #444;")
                self.plotter.show_grid(color=self.color_grid)
            elif target == 'odd':
                self.color_odd = hex_color
                self.btn_odd_color.setStyleSheet(f"background-color: {hex_color}; color: {txt_color};")
                self.update_mesh_colors()
            elif target == 'even':
                self.color_even = hex_color
                self.btn_even_color.setStyleSheet(f"background-color: {hex_color}; color: {txt_color};")
                self.update_mesh_colors()

    def update_mesh_colors(self):
        if not self.slice_cache: return
        for idx, item in enumerate(self.slice_cache):
            if item is None: continue
            _, _, _, actor = item
            color = self.color_odd if idx % 2 == 0 else self.color_even
            actor.prop.color = color
        self.plotter.render()

    def update_edge_visibility(self):
        show_edges = self.chk_show_edges.isChecked()
        for idx, item in enumerate(self.slice_cache):
            if item is None: continue
            _, _, _, actor = item
            actor.prop.show_edges = show_edges
        self.plotter.render()

    # --- 貼地模式 ---
    def toggle_place_on_face(self):
        if self.raw_mesh is None:
            QMessageBox.warning(self, "提示", "請先匯入模型！")
            return
        
        if not self.is_picking_mode:
            self.is_picking_mode = True
            self.lbl_info.setText("🎯 貼地模式已啟動：\n已切換回「原始模型」。請以「滑鼠左鍵」點擊要朝下的表面。")
            QApplication.setOverrideCursor(Qt.CrossCursor)
            
            self.plotter.clear()
            try:
                self.plotter.add_camera_orientation_widget()
            except AttributeError:
                pass
            self.plotter.show_grid(color=self.color_grid)
            
            pv_faces = np.hstack([np.full((len(self.raw_mesh.faces), 1), 3, dtype=np.int64), self.raw_mesh.faces]).ravel()
            pv_mesh = pv.PolyData(self.raw_mesh.vertices, pv_faces)
            pv_mesh = pv_mesh.compute_normals(cell_normals=False, point_normals=True, split_vertices=True)
            self.plotter.add_mesh(pv_mesh, color="white", smooth_shading=True, show_edges=True)
            self.plotter.reset_camera()
            self.plotter.render()
        else:
            self._cancel_picking_mode()

    def _cancel_picking_mode(self):
        self.is_picking_mode = False
        QApplication.restoreOverrideCursor()
        ext = self.raw_mesh.extents if self.raw_mesh else [0,0,0]
        self.lbl_info.setText(f"✅ 貼地完成。\n尺寸: {ext[0]:.1f} x {ext[1]:.1f} x {ext[2]:.1f} mm")
        self.generate_slices()

    def _on_pick_click(self, obj, event):
        if not self.is_picking_mode: return
        click_pos = self.plotter.iren.get_event_position()
        
        picker = vtk.vtkCellPicker()
        picker.SetTolerance(0.005)
        picker.Pick(click_pos[0], click_pos[1], 0, self.plotter.renderer)
        
        if picker.GetCellId() != -1:
            normal = np.array(picker.GetPickNormal())
            norm_val = np.linalg.norm(normal)
            if norm_val > 1e-6:
                normal = normal / norm_val
                matrix = trimesh.geometry.align_vectors(normal, [0, 0, -1])
                self.raw_mesh.apply_transform(matrix)
                
                bounds = self.raw_mesh.bounds
                center_xy = (bounds[0][:2] + bounds[1][:2]) * 0.5
                self.raw_mesh.apply_translation([-center_xy[0], -center_xy[1], -bounds[0][2]])
                
                self._cancel_picking_mode()

    # --- 模型載入與處理 ---
    def _prepare_loaded_mesh(self, mesh, source_name):
        bounds = mesh.bounds
        center_xy = (bounds[0][:2] + bounds[1][:2]) * 0.5
        mesh.apply_translation([-center_xy[0], -center_xy[1], -bounds[0][2]])

        self.raw_mesh = mesh
        ext = mesh.extents
        self.lbl_info.setText(f"已載入: {source_name}\n面數: {len(mesh.faces):,} 面\n尺寸: {ext[0]:.1f} x {ext[1]:.1f} x {ext[2]:.1f} mm")

    def load_demo_cyl_hemi(self):
        capsule = trimesh.creation.capsule(radius=20.0, height=260.0)
        mesh = capsule.slice_plane(plane_origin=[0, 0, -130], plane_normal=[0, 0, 1], cap=True)
        mesh.apply_translation([0, 0, 130])
        self._prepare_loaded_mesh(mesh, "30cm 完美圓柱半球體")
        self.generate_slices()

    def load_demo_box(self):
        box = trimesh.creation.box(extents=[40.0, 40.0, 200.0])
        box.apply_translation([0, 0, 100.0])
        self._prepare_loaded_mesh(box, "20cm 長方柱")
        self.generate_slices()

    def load_demo_frustum(self):
        vertices = np.array([
            [-50, -50, 0], [50, -50, 0], [50, 50, 0], [-50, 50, 0], 
            [-20, -20, 80], [20, -20, 80], [20, 20, 80], [-20, 20, 80]
        ])
        faces = np.array([
            [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], 
            [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], 
            [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]
        ])
        frustum = trimesh.Trimesh(vertices=vertices, faces=faces, process=True)
        self._prepare_loaded_mesh(frustum, "梯形台 8cm")
        self.generate_slices()

    def load_stl(self):
        filter_str = "支援的 3D 模型 (*.stl *.obj *.3mf *.ply);;STL (*.stl);;OBJ (*.obj);;3MF (*.3mf)"
        path, _ = QFileDialog.getOpenFileName(self, "選擇模型檔案", "", filter_str)
        if not path: return
        
        try:
            ext_type = os.path.splitext(path)[1].lower().lstrip('.') or 'stl'
            with open(path, 'rb') as f:
                mesh = trimesh.load(f, file_type=ext_type, force='mesh')
                
            if isinstance(mesh, trimesh.Scene):
                mesh = trimesh.util.concatenate(tuple(mesh.geometry.values()))

            if len(mesh.faces) > 10000:
                dlg = SimplifyDialog(mesh, self)
                if dlg.exec_() == QDialog.Accepted:
                    reduction = dlg.get_reduction()
                    if reduction > 0.0:
                        QApplication.setOverrideCursor(Qt.WaitCursor)
                        try:
                            pv_faces = np.hstack([np.full((len(mesh.faces), 1), 3, dtype=np.int64), mesh.faces]).ravel()
                            pv_mesh = pv.PolyData(mesh.vertices, pv_faces)
                            pv_mesh = pv_mesh.decimate(reduction)
                            new_faces = pv_mesh.faces.reshape(-1, 4)[:, 1:4]
                            mesh = trimesh.Trimesh(vertices=pv_mesh.points, faces=new_faces)
                        except Exception as e:
                            QMessageBox.warning(self, "簡化失敗", f"保持原解析度載入。\n錯誤：{e}")
                        finally:
                            QApplication.restoreOverrideCursor()

            self._prepare_loaded_mesh(mesh, os.path.basename(path))
            
        except Exception:
            QMessageBox.critical(self, "讀取失敗", traceback.format_exc())
            return
            
        self.generate_slices()

    # --- 核心切片多引擎 ---
    def generate_slices(self):
        if self.raw_mesh is None:
            QMessageBox.warning(self, "提示", "請先匯入模型！")
            return

        engine_index = self.combo_engine.currentIndex()
        
        # 檢查 CUDA 是否可用
        if engine_index == 2 and not HAS_CUDA:
            QMessageBox.warning(self, "缺少 CUDA 套件", "未偵測到 CuPy 模組。將降級使用 CPU (真 3D) 運算。\n請安裝 cupy-cuda12x 啟用 GPU 加速。")
            self.combo_engine.setCurrentIndex(0)
            engine_index = 0

        N = self.spin_slices.value()
        overlap = self.spin_overlap.value()
        total_h = self.raw_mesh.extents[2]
        slice_h = total_h / N
        show_edges = self.chk_show_edges.isChecked()

        self.spin_start.setMaximum(N)
        self.spin_end.setMaximum(N)

        QApplication.setOverrideCursor(Qt.WaitCursor)
        self.lbl_info.setText(f"🚀 啟動極速運算 (共 {N} 層)，請稍候...")
        QApplication.processEvents()

        try:
            self.slice_cache.clear()
            self.plotter.clear()
            
            try:
                self.plotter.add_camera_orientation_widget()
            except AttributeError:
                pass
            self.plotter.show_grid(color=self.color_grid)

            valid_count = 0

            # ================= 引擎 1 & 3：真 3D 空間切割 =================
            if engine_index == 0 or engine_index == 2:
                pv_faces = np.hstack([np.full((len(self.raw_mesh.faces), 1), 3, dtype=np.int64), self.raw_mesh.faces]).ravel()
                pv_mesh = pv.PolyData(self.raw_mesh.vertices, pv_faces)
                
                for idx in range(N):
                    if idx % max(1, N // 20) == 0:
                        self.lbl_info.setText(f"⏳ 正在執行真 3D 空間切割 ({idx}/{N} 層)...")
                        QApplication.processEvents()

                    z_bottom = idx * slice_h
                    z_top = (idx + 1) * slice_h + overlap
                    
                    try:
                        c1 = pv_mesh.clip(normal='-z', origin=(0, 0, z_bottom), crinkle=False)
                        if c1.n_points == 0: continue
                        c2 = c1.clip(normal='z', origin=(0, 0, z_top), crinkle=False)
                        if c2.n_points == 0: continue
                        
                        c2 = c2.triangulate()
                        wall_faces = c2.faces.reshape(-1, 4)[:, 1:4]
                        layer_tm = trimesh.Trimesh(vertices=c2.points, faces=wall_faces)
                        
                        sec_bot = self.raw_mesh.section(plane_origin=[0,0,z_bottom], plane_normal=[0,0,1])
                        cap_bot = self._generate_cap(sec_bot, face_down=True)
                        if cap_bot: layer_tm = trimesh.util.concatenate([layer_tm, cap_bot])
                        
                        sec_top = self.raw_mesh.section(plane_origin=[0,0,z_top], plane_normal=[0,0,1])
                        cap_top = self._generate_cap(sec_top, face_down=False)
                        if cap_top: layer_tm = trimesh.util.concatenate([layer_tm, cap_top])
                        
                        layer_tm.merge_vertices()
                        
                        p_faces = np.hstack([np.full((len(layer_tm.faces), 1), 3, dtype=np.int64), layer_tm.faces]).ravel()
                        pv_layer = pv.PolyData(layer_tm.vertices, p_faces)
                        pv_layer = pv_layer.compute_normals(split_vertices=True)
                        
                        color = self.color_odd if idx % 2 == 0 else self.color_even
                        actor = self.plotter.add_mesh(pv_layer, color=color, smooth_shading=True, show_edges=show_edges)
                        
                        self.slice_cache.append((layer_tm.copy(), pv_layer, pv_layer.points.copy(), actor))
                        valid_count += 1
                        
                    except Exception as e:
                        self.slice_cache.append(None)

            # ================= 引擎 2：2.5D 輪廓擠出 =================
            else:
                z_levels = np.linspace(slice_h * 0.5, total_h - slice_h * 0.5, N)
                sections = self.raw_mesh.section_multiplane(
                    plane_origin=[0.0, 0.0, 0.0],
                    plane_normal=[0.0, 0.0, 1.0],
                    heights=z_levels
                )
                for idx, sec in enumerate(sections):
                    if idx % max(1, N // 20) == 0:
                        self.lbl_info.setText(f"⏳ 正在執行 2.5D 擠出 ({idx}/{N} 層)...")
                        QApplication.processEvents()

                    if sec is None:
                        self.slice_cache.append(None)
                        continue
                    try:
                        extruded_tm = sec.extrude(slice_h + overlap)
                        if isinstance(extruded_tm, list):
                            extruded_tm = trimesh.util.concatenate(extruded_tm)
                        z_bottom = idx * slice_h
                        extruded_tm.apply_translation([0.0, 0.0, z_bottom])
                        
                        faces = extruded_tm.faces
                        pv_faces = np.hstack([np.full((len(faces), 1), 3, dtype=np.int64), faces]).ravel()
                        pv_mesh = pv.PolyData(extruded_tm.vertices.copy(), pv_faces)
                        
                        color = self.color_odd if idx % 2 == 0 else self.color_even
                        actor = self.plotter.add_mesh(pv_mesh, color=color, smooth_shading=False, show_edges=show_edges)
                        
                        self.slice_cache.append((extruded_tm, pv_mesh, extruded_tm.vertices.copy(), actor))
                        valid_count += 1
                    except:
                        self.slice_cache.append(None)

            self.update_slice_transforms()

            if self.plotter.bounds:
                self.plotter.reset_camera(bounds=self.plotter.bounds)
                self.plotter.view_isometric()

            self.lbl_info.setText(f"✅ 切片完成！成功 {valid_count}/{N} 層\n單層高度: {slice_h:.2f} mm")
        except Exception:
            QMessageBox.critical(self, "失敗", traceback.format_exc())
        finally:
            QApplication.restoreOverrideCursor()

    # --- 規則與矩陣運算 ---
    def _format_rule_text(self, r):
        s_txt = f"螺旋(中心:{r['spiral_cx']/10:.1f},{r['spiral_cy']/10:.1f} | {r['spiral_dth']:+.1f}°)" if (r['spiral_cx']!=0 or r['spiral_cy']!=0 or r['spiral_dth']!=0) else "無螺旋"
        o_txt = "純平移" if r['keep_ori'] else "隨軌轉"
        return f"層 {r['start']}~{r['end']} | {s_txt}[{o_txt}] | X{r['dx']/10:+.1f} Y{r['dy']/10:+.1f}"

    def _get_current_rule(self):
        return {
            'start': self.spin_start.value(),
            'end': self.spin_end.value(),
            'dx': self.spin_lr_cm.value() * 10.0,
            'dy': self.spin_fb_cm.value() * 10.0,
            'spiral_cx': self.spin_spiral_cx.value() * 10.0,
            'spiral_cy': self.spin_spiral_cy.value() * 10.0,
            'spiral_dth': self.spin_spiral_dth.value(),
            'keep_ori': self.chk_keep_ori.isChecked(),
            'mesh_dth': self.spin_mesh_dth.value()
        }

    def add_rule(self):
        rule = self._get_current_rule()
        self.shift_rules.append(rule)
        self.list_rules.addItem(self._format_rule_text(rule))
        self.list_rules.setCurrentRow(len(self.shift_rules) - 1)
        self.update_slice_transforms()

    def remove_selected_rule(self):
        row = self.list_rules.currentRow()
        if row >= 0:
            self.shift_rules.pop(row)
            self.list_rules.takeItem(row)
            self.update_slice_transforms()

    def on_select_rule(self, row):
        if 0 <= row < len(self.shift_rules):
            r = self.shift_rules[row]
            w_list = (self.spin_start, self.spin_end, self.spin_lr_cm, self.spin_fb_cm, 
                      self.spin_spiral_cx, self.spin_spiral_cy, self.spin_spiral_dth, self.chk_keep_ori, self.spin_mesh_dth)
            
            for w in w_list: w.blockSignals(True)
            
            self.spin_start.setValue(r['start'])
            self.spin_end.setValue(r['end'])
            self.spin_lr_cm.setValue(r['dx'] / 10.0)
            self.spin_fb_cm.setValue(r['dy'] / 10.0)
            self.spin_spiral_cx.setValue(r['spiral_cx'] / 10.0)
            self.spin_spiral_cy.setValue(r['spiral_cy'] / 10.0)
            self.spin_spiral_dth.setValue(r['spiral_dth'])
            self.chk_keep_ori.setChecked(r['keep_ori'])
            self.spin_mesh_dth.setValue(r['mesh_dth'])
            
            for w in w_list: w.blockSignals(False)

    def on_live_param_change(self):
        row = self.list_rules.currentRow()
        if 0 <= row < len(self.shift_rules):
            self.shift_rules[row] = self._get_current_rule()
            self.list_rules.item(row).setText(self._format_rule_text(self.shift_rules[row]))
            self.update_slice_transforms()

    def compute_layer_transforms(self, num_layers):
        offsets = np.zeros((num_layers, 2), dtype=np.float64)
        angles = np.zeros(num_layers, dtype=np.float64)
        carry = self.chk_carry.isChecked()

        for r in self.shift_rules:
            s = min(r['start'], r['end'])
            e = max(r['start'], r['end'])
            dx, dy = r['dx'], r['dy']
            cx, cy = r['spiral_cx'], r['spiral_cy']
            path_dth = r['spiral_dth']
            keep_ori, mesh_dth = r['keep_ori'], r['mesh_dth']

            for idx in range(num_layers):
                layer_num = idx + 1
                if s <= layer_num <= e:
                    steps = layer_num - s + 1
                elif carry and layer_num > e:
                    steps = e - s + 1
                else:
                    continue

                ox = steps * dx
                oy = steps * dy
                
                theta = np.radians(steps * path_dth)
                ox += cx - cx * np.cos(theta) + cy * np.sin(theta)
                oy += cy - cx * np.sin(theta) - cy * np.cos(theta)
                
                offsets[idx, 0] += ox
                offsets[idx, 1] += oy
                
                if not keep_ori:
                    angles[idx] += steps * path_dth
                angles[idx] += steps * mesh_dth

        return offsets, angles

    def update_slice_transforms(self):
        if not self.slice_cache: return
        N = len(self.slice_cache)
        offsets, angles = self.compute_layer_transforms(N)
        
        engine_index = self.combo_engine.currentIndex()
        use_cuda = (engine_index == 2) and HAS_CUDA

        if use_cuda:
            # === CUDA GPU 加速運算 (CuPy) ===
            d_offsets = cp.asarray(offsets)
            d_angles = cp.radians(cp.asarray(angles))
            
            for idx, item in enumerate(self.slice_cache):
                if item is None: continue
                _, pv_mesh, base_pts, _ = item
                
                d_pts = cp.asarray(base_pts)
                theta = d_angles[idx]
                ox = d_offsets[idx, 0]
                oy = d_offsets[idx, 1]
                
                c_val = cp.cos(theta)
                s_val = cp.sin(theta)
                
                rx = d_pts[:, 0] * c_val - d_pts[:, 1] * s_val
                ry = d_pts[:, 0] * s_val + d_pts[:, 1] * c_val
                
                d_pts[:, 0] = rx + ox
                d_pts[:, 1] = ry + oy
                
                pv_mesh.points = d_pts.get()
        else:
            # === 原生 CPU Numpy 運算 ===
            for idx, item in enumerate(self.slice_cache):
                if item is None: continue
                _, pv_mesh, base_pts, _ = item
                
                ox, oy = offsets[idx]
                theta = np.radians(angles[idx])
                
                c_val, s_val = np.cos(theta), np.sin(theta)
                new_pts = base_pts.copy()
                rx = base_pts[:, 0] * c_val - base_pts[:, 1] * s_val
                ry = base_pts[:, 0] * s_val + base_pts[:, 1] * c_val
                new_pts[:, 0] = rx + ox
                new_pts[:, 1] = ry + oy
                
                pv_mesh.points = new_pts

        self.plotter.render()

    def export_stl(self):
        if not self.slice_cache: return
        path, _ = QFileDialog.getSaveFileName(self, "匯出", "stl_slice_shifter_v3.4.stl", "STL (*.stl)")
        if not path: return

        QApplication.setOverrideCursor(Qt.WaitCursor)
        try:
            N = len(self.slice_cache)
            offsets, angles = self.compute_layer_transforms(N)
            meshes = []

            for idx, item in enumerate(self.slice_cache):
                if item is None: continue
                extruded_tm, _, _, _ = item
                m = extruded_tm.copy()
                
                matrix = trimesh.transformations.euler_matrix(0, 0, np.radians(angles[idx]))
                matrix[0, 3] = offsets[idx, 0]
                matrix[1, 3] = offsets[idx, 1]
                m.apply_transform(matrix)
                meshes.append(m)

            combined = trimesh.util.concatenate(meshes)
            with open(path, 'wb') as f:
                combined.export(f, file_type='stl')
            QMessageBox.information(self, "成功", f"匯出至:\n{path}")
        except Exception:
            QMessageBox.critical(self, "失敗", traceback.format_exc())
        finally:
            QApplication.restoreOverrideCursor()

if __name__ == "__main__":
    app = QApplication(sys.argv)
    win = STLSliceShifterApp()
    win.show()
    sys.exit(app.exec_())