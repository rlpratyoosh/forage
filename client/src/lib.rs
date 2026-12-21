use forage_network::{ClientPacket, Error as NetError, ServerPacket};
use std::cell::RefCell;
use std::collections::HashMap;
use std::f32::consts::{FRAC_PI_2, PI, TAU};
use std::rc::Rc;
use wasm_bindgen::prelude::*;

const CHUNK_CELLS: usize = 32;
const CHUNK_AREA: usize = CHUNK_CELLS * CHUNK_CELLS;
const CHUNK_PIXELS: f32 = 1024.0;
const CELL_PIXELS: f32 = 32.0;

const ERR_NONE: u8 = 0;
const ERR_SERVER_FULL: u8 = 1;
const ERR_BAD_REQUEST: u8 = 2;
const ERR_INVALID_REQUEST: u8 = 3;
const ERR_ENGINE_FAILURE: u8 = 4;
const ERR_SERVER_FAILURE: u8 = 5;
const ERR_CONNECTION: u8 = 6;
const ERR_LINK_CLOSED: u8 = 7;

enum DecodedMessage {
    Packet(ServerPacket),
    Error(NetError),
}

#[derive(Clone, Copy)]
struct AntTransition {
    old_idx: u16,
    new_idx: u16,
    prev_angle: f32,
    target_angle: f32,
    seed: u16,
    moving: bool,
}

struct ClientChunk {
    ant_bitboards: [u64; 16],
    ant_transitions: Vec<AntTransition>,
    pheromone_strengths: [u8; CHUNK_AREA],
    food_quantities: [u8; CHUNK_AREA],
    cell_angles: [f32; CHUNK_AREA],
    cell_seeds: [u16; CHUNK_AREA],
}

struct ClientState {
    connection_state: u8,
    fatal_error_code: u8,
    notice_code: u8,
    notice_seq: u32,
    close_code: u16,
    nest_idx: u32,
    map_area: u64,
    no_of_chunks: u32,
    chunks_per_player: u16,
    chunks: HashMap<u32, ClientChunk>,
    ant_buffer: Vec<f32>,
    food_buffer: Vec<f32>,
    nest_buffer: Vec<f32>,
    pheromone_rgba: Vec<u8>,
    pheromone_width: u32,
    pheromone_height: u32,
    pheromone_world_x: f32,
    pheromone_world_y: f32,
    pheromone_world_w: f32,
    pheromone_world_h: f32,
    minimap_rgba: Vec<u8>,
    last_tick_time: f64,
    tick_duration_ms: f64,
    tick_count: u64,
    visible_ants: u32,
    visible_food: u32,
    visible_pheromones: u32,
}

impl Default for ClientState {
    fn default() -> Self {
        Self {
            connection_state: 0,
            fatal_error_code: ERR_NONE,
            notice_code: ERR_NONE,
            notice_seq: 0,
            close_code: 0,
            nest_idx: 0,
            map_area: 0,
            no_of_chunks: 0,
            chunks_per_player: 0,
            chunks: HashMap::new(),
            ant_buffer: Vec::new(),
            food_buffer: Vec::new(),
            nest_buffer: Vec::new(),
            pheromone_rgba: Vec::new(),
            pheromone_width: 0,
            pheromone_height: 0,
            pheromone_world_x: 0.0,
            pheromone_world_y: 0.0,
            pheromone_world_w: 0.0,
            pheromone_world_h: 0.0,
            minimap_rgba: Vec::new(),
            last_tick_time: 0.0,
            tick_duration_ms: 100.0,
            tick_count: 0,
            visible_ants: 0,
            visible_food: 0,
            visible_pheromones: 0,
        }
    }
}

#[wasm_bindgen]
pub struct GameClient {
    socket: web_sys::WebSocket,
    state: Rc<RefCell<ClientState>>,
    last_requested_chunks: Vec<u32>,
}

#[wasm_bindgen]
impl GameClient {
    #[wasm_bindgen(constructor)]
    pub fn new(url: &str) -> Result<GameClient, JsValue> {
        let socket = web_sys::WebSocket::new(url)?;
        socket.set_binary_type(web_sys::BinaryType::Arraybuffer);

        let state = Rc::new(RefCell::new(ClientState::default()));

        let onopen_socket = socket.clone();
        let onopen_state = Rc::clone(&state);
        let onopen_callback = Closure::<dyn FnMut(web_sys::Event)>::wrap(Box::new(move |_| {
            let packet = ClientPacket::Join;
            let sent = wincode::serialize(&packet)
                .ok()
                .and_then(|bytes| onopen_socket.send_with_u8_array(&bytes).ok())
                .is_some();
            if sent {
                onopen_state.borrow_mut().connection_state = 1;
            } else {
                let mut mutable_state = onopen_state.borrow_mut();
                mutable_state.fatal_error_code = ERR_CONNECTION;
                mutable_state.connection_state = 4;
                drop(mutable_state);
                let _ = onopen_socket.close();
            }
        }));
        socket.set_onopen(Some(onopen_callback.as_ref().unchecked_ref()));
        onopen_callback.forget();

        let onclose_state = Rc::clone(&state);
        let onclose_callback =
            Closure::<dyn FnMut(web_sys::CloseEvent)>::wrap(Box::new(move |e: web_sys::CloseEvent| {
                let mut mutable_state = onclose_state.borrow_mut();
                mutable_state.close_code = e.code();
                if mutable_state.fatal_error_code == ERR_NONE {
                    mutable_state.fatal_error_code = ERR_LINK_CLOSED;
                }
                if mutable_state.connection_state != 4 {
                    mutable_state.connection_state = 3;
                }
            }));
        socket.set_onclose(Some(onclose_callback.as_ref().unchecked_ref()));
        onclose_callback.forget();

        let onerror_state = Rc::clone(&state);
        let onerror_callback = Closure::<dyn FnMut(web_sys::Event)>::wrap(Box::new(move |_| {
            let mut mutable_state = onerror_state.borrow_mut();
            mutable_state.connection_state = 4;
            if mutable_state.fatal_error_code == ERR_NONE {
                mutable_state.fatal_error_code = ERR_CONNECTION;
            }
        }));
        socket.set_onerror(Some(onerror_callback.as_ref().unchecked_ref()));
        onerror_callback.forget();

        let onmessage_socket = socket.clone();
        let closure_state = Rc::clone(&state);
        let onmessage_callback = Closure::<dyn FnMut(web_sys::MessageEvent)>::wrap(Box::new(
            move |e: web_sys::MessageEvent| {
                let Ok(array_buffer) = e.data().dyn_into::<js_sys::ArrayBuffer>() else {
                    return;
                };
                let raw_bytes = js_sys::Uint8Array::new(&array_buffer).to_vec();
                let Some(decoded) = decode_server_message(&raw_bytes) else {
                    return;
                };

                let should_close = {
                    let mut mutable_state = closure_state.borrow_mut();
                    let mutable_state = &mut *mutable_state;

                    match decoded {
                        DecodedMessage::Error(err) => apply_server_error(mutable_state, err),
                        DecodedMessage::Packet(server_packet) => {
                            if mutable_state.connection_state >= 3 {
                                false
                            } else {
                                match server_packet {
                                    ServerPacket::Welcome {
                                        nest_idx,
                                        map_area,
                                        no_of_chunks,
                                        chunks_per_player,
                                        snapshots,
                                    } => {
                                        let map_w = no_of_chunks.isqrt();
                                        let territory_w = chunks_per_player.isqrt() as u32;
                                        if map_area == 0
                                            || map_w == 0
                                            || territory_w == 0
                                            || map_w < territory_w
                                        {
                                            mutable_state.fatal_error_code = ERR_SERVER_FAILURE;
                                            mutable_state.connection_state = 4;
                                            true
                                        } else {
                                            mutable_state.connection_state = 2;
                                            mutable_state.fatal_error_code = ERR_NONE;
                                            mutable_state.nest_idx = nest_idx;
                                            mutable_state.map_area = map_area;
                                            mutable_state.no_of_chunks = no_of_chunks;
                                            mutable_state.chunks_per_player = chunks_per_player;
                                            mutable_state.last_tick_time = js_sys::Date::now();
                                            for snapshot in snapshots {
                                                if snapshot.tick_count > mutable_state.tick_count {
                                                    mutable_state.tick_count = snapshot.tick_count;
                                                }
                                                let client_chunk =
                                                    build_chunk_from_snapshot(snapshot);
                                                mutable_state
                                                    .chunks
                                                    .insert(client_chunk.0, client_chunk.1);
                                            }
                                            false
                                        }
                                    }

                                    ServerPacket::Snapshot(snapshot) => {
                                        mutable_state.tick_count = snapshot.tick_count;
                                        let (chunk_idx, client_chunk) =
                                            build_chunk_from_snapshot(snapshot);
                                        mutable_state.chunks.insert(chunk_idx, client_chunk);
                                        false
                                    }

                                    ServerPacket::Delta(delta) => {
                                        let now = js_sys::Date::now();
                                        if delta.tick_count > mutable_state.tick_count {
                                            let elapsed = now - mutable_state.last_tick_time;
                                            if mutable_state.last_tick_time > 0.0
                                                && elapsed > 45.0
                                                && elapsed < 250.0
                                            {
                                                mutable_state.tick_duration_ms =
                                                    mutable_state.tick_duration_ms * 0.75
                                                        + elapsed * 0.25;
                                            }
                                            mutable_state.last_tick_time = now;
                                            mutable_state.tick_count = delta.tick_count;
                                        }

                                        if let Some(client_chunk) =
                                            mutable_state.chunks.get_mut(&delta.chunk_idx)
                                        {
                                            apply_chunk_delta(client_chunk, delta);
                                        }
                                        false
                                    }
                                }
                            }
                        }
                    }
                };

                if should_close {
                    let _ = onmessage_socket.close();
                }
            },
        ));
        socket.set_onmessage(Some(onmessage_callback.as_ref().unchecked_ref()));
        onmessage_callback.forget();

        Ok(GameClient {
            socket,
            state,
            last_requested_chunks: Vec::new(),
        })
    }

    pub fn connection_state(&self) -> u8 {
        self.state.borrow().connection_state
    }

    pub fn error_code(&self) -> u8 {
        self.state.borrow().fatal_error_code
    }

    pub fn notice_code(&self) -> u8 {
        self.state.borrow().notice_code
    }

    pub fn notice_seq(&self) -> u32 {
        self.state.borrow().notice_seq
    }

    pub fn close_code(&self) -> u16 {
        self.state.borrow().close_code
    }

    pub fn is_ready(&self) -> bool {
        self.state.borrow().map_area > 0
    }

    pub fn get_initial_cam_x(&self) -> f64 {
        let state = self.state.borrow();
        if state.chunks_per_player == 0 || state.no_of_chunks == 0 {
            return 0.0;
        }
        let map_width_chunks = state.no_of_chunks.isqrt() as i32;
        let territory_width = state.chunks_per_player.isqrt() as i32;
        if territory_width == 0 || map_width_chunks < territory_width {
            return 0.0;
        }
        let territory_col = (state.nest_idx as i32) % (map_width_chunks / territory_width);
        (territory_col * territory_width) as f64 * CHUNK_PIXELS as f64 + 16.0
    }

    pub fn get_initial_cam_y(&self) -> f64 {
        let state = self.state.borrow();
        if state.chunks_per_player == 0 || state.no_of_chunks == 0 {
            return 0.0;
        }
        let map_width_chunks = state.no_of_chunks.isqrt() as i32;
        let territory_width = state.chunks_per_player.isqrt() as i32;
        if territory_width == 0 || map_width_chunks < territory_width {
            return 0.0;
        }
        let territory_row = (state.nest_idx as i32) / (map_width_chunks / territory_width);
        (territory_row * territory_width) as f64 * CHUNK_PIXELS as f64 + 16.0
    }

    pub fn get_nest_idx(&self) -> u32 {
        self.state.borrow().nest_idx
    }

    pub fn get_tick_count(&self) -> u64 {
        self.state.borrow().tick_count
    }

    pub fn get_visible_ants(&self) -> u32 {
        self.state.borrow().visible_ants
    }

    pub fn get_visible_food(&self) -> u32 {
        self.state.borrow().visible_food
    }

    pub fn get_visible_pheromones(&self) -> u32 {
        self.state.borrow().visible_pheromones
    }

    pub fn get_cached_chunks(&self) -> u32 {
        self.state.borrow().chunks.len() as u32
    }

    pub fn get_map_width_chunks(&self) -> u32 {
        let state = self.state.borrow();
        if state.no_of_chunks == 0 {
            return 0;
        }
        state.no_of_chunks.isqrt()
    }

    pub fn get_chunks_per_player(&self) -> u16 {
        self.state.borrow().chunks_per_player
    }

    pub fn get_map_width_pixels(&self) -> f32 {
        let state = self.state.borrow();
        if state.no_of_chunks == 0 {
            return 0.0;
        }
        (state.no_of_chunks.isqrt() as f32) * CHUNK_PIXELS
    }

    pub fn spawn_food(&self, x: f64, y: f64, amount: u8) -> bool {
        if self.socket.ready_state() != web_sys::WebSocket::OPEN {
            return false;
        }

        let chunk_col = (x / CHUNK_PIXELS as f64).floor() as i32;
        let chunk_row = (y / CHUNK_PIXELS as f64).floor() as i32;

        let state = self.state.borrow();
        if state.connection_state != 2 || state.no_of_chunks == 0 {
            return false;
        }
        let map_width_chunks = state.no_of_chunks.isqrt() as i32;

        if chunk_col < 0
            || chunk_row < 0
            || chunk_col >= map_width_chunks
            || chunk_row >= map_width_chunks
        {
            return false;
        }

        let chunk_idx = (chunk_row * map_width_chunks + chunk_col) as u32;
        let local_x = x - (chunk_col as f64) * CHUNK_PIXELS as f64;
        let local_y = y - (chunk_row as f64) * CHUNK_PIXELS as f64;

        let local_col = ((local_x / CELL_PIXELS as f64).floor() as i32).clamp(0, 31) as u16;
        let local_row = ((local_y / CELL_PIXELS as f64).floor() as i32).clamp(0, 31) as u16;
        let local_idx = local_row * 32 + local_col;

        let packet = ClientPacket::SpawnFood {
            chunk_idx,
            local_idx,
            quantity: amount,
        };

        if let Ok(bytes) = wincode::serialize(&packet) {
            self.socket.send_with_u8_array(&bytes).is_ok()
        } else {
            false
        }
    }

    pub fn ants_ptr(&self) -> *const f32 {
        self.state.borrow().ant_buffer.as_ptr()
    }

    pub fn ants_len(&self) -> usize {
        self.state.borrow().ant_buffer.len()
    }

    pub fn foods_ptr(&self) -> *const f32 {
        self.state.borrow().food_buffer.as_ptr()
    }

    pub fn foods_len(&self) -> usize {
        self.state.borrow().food_buffer.len()
    }

    pub fn nests_ptr(&self) -> *const f32 {
        self.state.borrow().nest_buffer.as_ptr()
    }

    pub fn nests_len(&self) -> usize {
        self.state.borrow().nest_buffer.len()
    }

    pub fn pheromone_ptr(&self) -> *const u8 {
        self.state.borrow().pheromone_rgba.as_ptr()
    }

    pub fn pheromone_len(&self) -> usize {
        self.state.borrow().pheromone_rgba.len()
    }

    pub fn pheromone_width(&self) -> u32 {
        self.state.borrow().pheromone_width
    }

    pub fn pheromone_height(&self) -> u32 {
        self.state.borrow().pheromone_height
    }

    pub fn pheromone_world_x(&self) -> f32 {
        self.state.borrow().pheromone_world_x
    }

    pub fn pheromone_world_y(&self) -> f32 {
        self.state.borrow().pheromone_world_y
    }

    pub fn pheromone_world_w(&self) -> f32 {
        self.state.borrow().pheromone_world_w
    }

    pub fn pheromone_world_h(&self) -> f32 {
        self.state.borrow().pheromone_world_h
    }

    pub fn minimap_ptr(&self) -> *const u8 {
        self.state.borrow().minimap_rgba.as_ptr()
    }

    pub fn minimap_len(&self) -> usize {
        self.state.borrow().minimap_rgba.len()
    }

    pub fn update_minimap(&mut self) {
        let mut state = self.state.borrow_mut();
        let state = &mut *state;
        if state.no_of_chunks == 0 || state.chunks_per_player == 0 {
            return;
        }

        let side = state.no_of_chunks.isqrt() as usize;
        let territory_width = state.chunks_per_player.isqrt() as usize;
        if side == 0 || territory_width == 0 || side < territory_width {
            return;
        }
        let expected_len = side * side * 4;
        if state.minimap_rgba.len() != expected_len {
            state.minimap_rgba.resize(expected_len, 0);
        }

        let own_col = (state.nest_idx as usize) % (side / territory_width);
        let own_row = (state.nest_idx as usize) / (side / territory_width);
        let own_c0 = own_col * territory_width;
        let own_r0 = own_row * territory_width;

        for row in 0..side {
            for col in 0..side {
                let chunk_idx = (row * side + col) as u32;
                let px = (row * side + col) * 4;
                let in_own_territory = col >= own_c0
                    && col < own_c0 + territory_width
                    && row >= own_r0
                    && row < own_r0 + territory_width;

                if let Some(chunk) = state.chunks.get(&chunk_idx) {
                    let mut pher_max = 0u8;
                    let mut food_sum = 0u32;
                    for idx in 0..CHUNK_AREA {
                        let p = chunk.pheromone_strengths[idx];
                        if p > pher_max {
                            pher_max = p;
                        }
                        food_sum += chunk.food_quantities[idx] as u32;
                    }
                    let ant_count = chunk.ant_transitions.len();

                    let mut r: u8 = if in_own_territory { 32 } else { 22 };
                    let mut g: u8 = if in_own_territory { 56 } else { 42 };
                    let mut b: u8 = if in_own_territory { 38 } else { 30 };

                    if pher_max > 0 {
                        let t = (pher_max as f32 / 140.0).min(1.0);
                        r = (r as f32 + t * 28.0) as u8;
                        g = (g as f32 + t * 145.0) as u8;
                        b = (b as f32 + t * 140.0) as u8;
                    }
                    if food_sum > 0 {
                        let t = (food_sum as f32 / 400.0).min(1.0);
                        r = r.saturating_add((t * 60.0) as u8);
                        g = g.saturating_add((t * 170.0) as u8);
                    }
                    if ant_count > 0 {
                        let t = (ant_count as f32 / 40.0).min(1.0);
                        r = r.saturating_add((t * 175.0) as u8);
                        g = g.saturating_add((t * 125.0) as u8);
                        b = b.saturating_add((t * 35.0) as u8);
                    }

                    state.minimap_rgba[px] = r;
                    state.minimap_rgba[px + 1] = g;
                    state.minimap_rgba[px + 2] = b;
                    state.minimap_rgba[px + 3] = 255;
                } else {
                    state.minimap_rgba[px] = if in_own_territory { 18 } else { 11 };
                    state.minimap_rgba[px + 1] = if in_own_territory { 31 } else { 21 };
                    state.minimap_rgba[px + 2] = if in_own_territory { 23 } else { 18 };
                    state.minimap_rgba[px + 3] = 255;
                }
            }
        }
    }

    pub fn update_render_state(
        &mut self,
        cam_x: f64,
        cam_y: f64,
        viewport_width_px: f64,
        viewport_height_px: f64,
    ) {
        let mut state = self.state.borrow_mut();
        let state = &mut *state;

        state.ant_buffer.clear();
        state.food_buffer.clear();
        state.nest_buffer.clear();
        state.visible_ants = 0;
        state.visible_food = 0;
        state.visible_pheromones = 0;

        if state.chunks_per_player == 0 || state.no_of_chunks == 0 {
            state.pheromone_width = 0;
            state.pheromone_height = 0;
            return;
        }

        let map_width_chunks = state.no_of_chunks.isqrt() as i32;
        let territory_width = state.chunks_per_player.isqrt() as i32;

        let min_col = ((cam_x / CHUNK_PIXELS as f64).floor() as i32).max(0);
        let max_col =
            (((cam_x + viewport_width_px) / CHUNK_PIXELS as f64).ceil() as i32).min(map_width_chunks - 1);
        let min_row = ((cam_y / CHUNK_PIXELS as f64).floor() as i32).max(0);
        let max_row = (((cam_y + viewport_height_px) / CHUNK_PIXELS as f64).ceil() as i32)
            .min(map_width_chunks - 1);

        if min_col > max_col || min_row > max_row {
            state.pheromone_width = 0;
            state.pheromone_height = 0;
            return;
        }

        let mut needed_chunks =
            Vec::with_capacity(((max_row - min_row + 1) * (max_col - min_col + 1)) as usize);
        for row in min_row..=max_row {
            for col in min_col..=max_col {
                needed_chunks.push((row * map_width_chunks + col) as u32);
            }
        }

        if needed_chunks != self.last_requested_chunks
            && state.connection_state == 2
            && self.socket.ready_state() == web_sys::WebSocket::OPEN
        {
            let packet = ClientPacket::UpdateViewport {
                chunks: needed_chunks.clone(),
            };
            if let Ok(bytes) = wincode::serialize(&packet) {
                if self.socket.send_with_u8_array(&bytes).is_ok() {
                    self.last_requested_chunks = needed_chunks;
                }
            }
        }

        let now = js_sys::Date::now();
        let tick_ms = state.tick_duration_ms.clamp(50.0, 220.0);
        let progress = ((now - state.last_tick_time) / tick_ms).clamp(0.0, 1.0) as f32;
        let eased_angle_progress = progress * progress * (3.0 - 2.0 * progress);

        let territories_per_row = map_width_chunks / territory_width;
        let total_nests = state.no_of_chunks / (state.chunks_per_player as u32);
        for nest_id in 0..total_nests {
            let territory_col = (nest_id as i32) % territories_per_row;
            let territory_row = (nest_id as i32) / territories_per_row;
            let nest_chunk_col = territory_col * territory_width;
            let nest_chunk_row = territory_row * territory_width;

            if nest_chunk_col >= min_col - 1
                && nest_chunk_col <= max_col + 1
                && nest_chunk_row >= min_row - 1
                && nest_chunk_row <= max_row + 1
            {
                let abs_x = (nest_chunk_col as f32) * CHUNK_PIXELS + 16.0;
                let abs_y = (nest_chunk_row as f32) * CHUNK_PIXELS + 16.0;
                state.nest_buffer.push(abs_x);
                state.nest_buffer.push(abs_y);
                state
                    .nest_buffer
                    .push(if nest_id == state.nest_idx { 1.0 } else { 0.0 });
            }
        }

        let span_cols = (max_col - min_col + 1) as usize;
        let span_rows = (max_row - min_row + 1) as usize;
        let max_span = span_cols.max(span_rows);
        let step: usize = if max_span > 24 {
            4
        } else if max_span > 12 {
            2
        } else {
            1
        };
        let chunk_grid_cells = CHUNK_CELLS / step;
        let grid_w = span_cols * chunk_grid_cells;
        let grid_h = span_rows * chunk_grid_cells;

        state.pheromone_width = grid_w as u32;
        state.pheromone_height = grid_h as u32;
        state.pheromone_world_x = (min_col as f32) * CHUNK_PIXELS;
        state.pheromone_world_y = (min_row as f32) * CHUNK_PIXELS;
        state.pheromone_world_w = (span_cols as f32) * CHUNK_PIXELS;
        state.pheromone_world_h = (span_rows as f32) * CHUNK_PIXELS;

        let rgba_len = grid_w * grid_h * 4;
        state.pheromone_rgba.clear();
        state.pheromone_rgba.resize(rgba_len, 0);

        for row in min_row..=max_row {
            let row_offset = (row - min_row) as usize * chunk_grid_cells;
            let row_id = row as u32 * map_width_chunks as u32;

            for col in min_col..=max_col {
                let col_offset = (col - min_col) as usize * chunk_grid_cells;
                let chunk_idx = row_id + col as u32;

                let Some(chunk) = state.chunks.get(&chunk_idx) else {
                    continue;
                };

                let chunk_pixel_x = (col as f32) * CHUNK_PIXELS;
                let chunk_pixel_y = (row as f32) * CHUNK_PIXELS;

                for local_idx in 0..CHUNK_AREA {
                    let food_quantity = chunk.food_quantities[local_idx];
                    if food_quantity > 1 {
                        let local_col = (local_idx & 31) as f32;
                        let local_row = (local_idx >> 5) as f32;
                        state
                            .food_buffer
                            .push(chunk_pixel_x + local_col * CELL_PIXELS + 16.0);
                        state
                            .food_buffer
                            .push(chunk_pixel_y + local_row * CELL_PIXELS + 16.0);
                        state.food_buffer.push(food_quantity as f32 / 254.0);
                        state.visible_food += food_quantity as u32;
                    }

                    let pheromone_strength = chunk.pheromone_strengths[local_idx];
                    if pheromone_strength > 0 {
                        state.visible_pheromones += 1;
                    }
                }

                for gy in 0..chunk_grid_cells {
                    let src_r0 = gy * step;
                    let dst_y = row_offset + gy;
                    for gx in 0..chunk_grid_cells {
                        let src_c0 = gx * step;
                        let mut peak = 0u8;
                        for sr in 0..step {
                            let base = (src_r0 + sr) * CHUNK_CELLS + src_c0;
                            for sc in 0..step {
                                let v = chunk.pheromone_strengths[base + sc];
                                if v > peak {
                                    peak = v;
                                }
                            }
                        }

                        if peak > 0 {
                            let dst_x = col_offset + gx;
                            let px = (dst_y * grid_w + dst_x) * 4;
                            let t = (peak as f32 / 200.0).min(1.0);
                            let (r, g, b, a) = pheromone_color(t);
                            state.pheromone_rgba[px] = r;
                            state.pheromone_rgba[px + 1] = g;
                            state.pheromone_rgba[px + 2] = b;
                            state.pheromone_rgba[px + 3] = a;
                        }
                    }
                }

                let time_tick = state.tick_count as f32 + progress;
                for tr in &chunk.ant_transitions {
                    let prev_col = (tr.old_idx & 31) as f32;
                    let prev_row = (tr.old_idx >> 5) as f32;
                    let next_col = (tr.new_idx & 31) as f32;
                    let next_row = (tr.new_idx >> 5) as f32;

                    let interp_col = prev_col + (next_col - prev_col) * progress;
                    let interp_row = prev_row + (next_row - prev_row) * progress;

                    let angle = lerp_angle(tr.prev_angle, tr.target_angle, eased_angle_progress);
                    let gait_phase = time_tick * PI * 2.2 + (tr.seed as f32) * 0.43;

                    let sway = if tr.moving {
                        gait_phase.sin() * 1.4
                    } else {
                        0.0
                    };
                    let perp_x = -angle.sin() * sway;
                    let perp_y = angle.cos() * sway;

                    let ant_abs_x = chunk_pixel_x + interp_col * CELL_PIXELS + 16.0 + perp_x;
                    let ant_abs_y = chunk_pixel_y + interp_row * CELL_PIXELS + 16.0 + perp_y;
                    let trail_intensity = chunk.pheromone_strengths[tr.new_idx as usize] as f32 / 255.0;

                    state.ant_buffer.push(ant_abs_x);
                    state.ant_buffer.push(ant_abs_y);
                    state.ant_buffer.push(angle);
                    state.ant_buffer.push(gait_phase);
                    state.ant_buffer.push(if tr.moving { 1.0 } else { 0.0 });
                    state.ant_buffer.push(trail_intensity);
                    state.visible_ants += 1;
                }
            }
        }
    }
}

fn decode_server_message(raw_bytes: &[u8]) -> Option<DecodedMessage> {
    if let Ok(packet) = wincode::deserialize::<ServerPacket>(raw_bytes) {
        return Some(DecodedMessage::Packet(packet));
    }
    if raw_bytes.len() == 4 {
        if let Ok(err) = wincode::deserialize::<NetError>(raw_bytes) {
            return Some(DecodedMessage::Error(err));
        }
    }
    None
}

fn apply_server_error(state: &mut ClientState, err: NetError) -> bool {
    match err {
        NetError::ServerFull => {
            state.fatal_error_code = ERR_SERVER_FULL;
            state.connection_state = 4;
            true
        }
        NetError::EngineFailure => {
            state.fatal_error_code = ERR_ENGINE_FAILURE;
            state.connection_state = 4;
            true
        }
        NetError::ServerFailure => {
            state.fatal_error_code = ERR_SERVER_FAILURE;
            state.connection_state = 4;
            true
        }
        NetError::BadRequest => {
            if state.map_area == 0 {
                state.fatal_error_code = ERR_BAD_REQUEST;
                state.connection_state = 4;
                true
            } else {
                state.notice_code = ERR_BAD_REQUEST;
                state.notice_seq = state.notice_seq.wrapping_add(1);
                false
            }
        }
        NetError::InvalidRequest => {
            if state.map_area == 0 {
                state.fatal_error_code = ERR_INVALID_REQUEST;
                state.connection_state = 4;
                true
            } else {
                state.notice_code = ERR_INVALID_REQUEST;
                state.notice_seq = state.notice_seq.wrapping_add(1);
                false
            }
        }
    }
}

fn build_chunk_from_snapshot(snapshot: forage_network::ChunkSnapshot) -> (u32, ClientChunk) {
    let mut food_quantities = [0u8; CHUNK_AREA];
    for (idx, quantity) in snapshot.food_quantities {
        if let Some(slot) = food_quantities.get_mut(idx as usize) {
            *slot = quantity;
        }
    }

    let mut cell_angles = [0.0f32; CHUNK_AREA];
    let mut cell_seeds = [0u16; CHUNK_AREA];
    let mut transitions = Vec::new();

    for i in 0..16 {
        let mut b = snapshot.ant_bitboards[i];
        while b != 0 {
            let bit_idx = b.trailing_zeros();
            let local_idx = ((i << 6) + bit_idx as usize) as u16;
            let seed = (snapshot.chunk_idx as u16)
                .wrapping_mul(131)
                .wrapping_add(local_idx);
            let angle = ((seed as f32) * 0.618_034).fract() * TAU - PI;
            cell_angles[local_idx as usize] = angle;
            cell_seeds[local_idx as usize] = seed;
            transitions.push(AntTransition {
                old_idx: local_idx,
                new_idx: local_idx,
                prev_angle: angle,
                target_angle: angle,
                seed,
                moving: false,
            });
            b &= b - 1;
        }
    }

    (
        snapshot.chunk_idx,
        ClientChunk {
            ant_bitboards: snapshot.ant_bitboards,
            ant_transitions: transitions,
            pheromone_strengths: snapshot.pheromone_strengths,
            food_quantities,
            cell_angles,
            cell_seeds,
        },
    )
}

fn apply_chunk_delta(client_chunk: &mut ClientChunk, delta: forage_network::ChunkDelta) {
    let mut unmatched_old = client_chunk.ant_bitboards;
    let mut unmatched_new = delta.ant_bitboards;
    client_chunk.ant_bitboards = delta.ant_bitboards;

    let mut transitions = Vec::with_capacity(64);
    let mut next_angles = [0.0f32; CHUNK_AREA];
    let mut next_seeds = [0u16; CHUNK_AREA];

    for i in 0..16 {
        let mut exact = unmatched_old[i] & unmatched_new[i];
        unmatched_old[i] &= !exact;
        unmatched_new[i] &= !exact;
        while exact != 0 {
            let bit_idx = exact.trailing_zeros();
            let local_idx = ((i << 6) + bit_idx as usize) as u16;
            let prev_angle = client_chunk.cell_angles[local_idx as usize];
            let seed = client_chunk.cell_seeds[local_idx as usize];
            next_angles[local_idx as usize] = prev_angle;
            next_seeds[local_idx as usize] = seed;
            transitions.push(AntTransition {
                old_idx: local_idx,
                new_idx: local_idx,
                prev_angle,
                target_angle: prev_angle,
                seed,
                moving: false,
            });
            exact &= exact - 1;
        }
    }

    for i in 0..16 {
        let mut new_bits = unmatched_new[i];
        while new_bits != 0 {
            let bit_idx = new_bits.trailing_zeros();
            let new_local_idx = ((i << 6) + bit_idx as usize) as u16;
            let new_col = (new_local_idx & 31) as i32;
            let new_row = (new_local_idx >> 5) as i32;

            let mut found_old_idx = None;
            for dr in -1..=1 {
                for dc in -1..=1 {
                    if dr == 0 && dc == 0 {
                        continue;
                    }
                    let nr = new_row + dr;
                    let nc = new_col + dc;
                    if (0..32).contains(&nr) && (0..32).contains(&nc) {
                        let old_idx = (nr * 32 + nc) as usize;
                        let old_board_idx = old_idx >> 6;
                        let old_bit_idx = old_idx & 63;
                        if (unmatched_old[old_board_idx] >> old_bit_idx) & 1 == 1 {
                            unmatched_old[old_board_idx] &= !(1 << old_bit_idx);
                            found_old_idx = Some((old_idx as u16, nc, nr));
                            break;
                        }
                    }
                }
                if found_old_idx.is_some() {
                    break;
                }
            }

            if let Some((old_idx, old_col, old_row)) = found_old_idx {
                let dx = (new_col - old_col) as f32;
                let dy = (new_row - old_row) as f32;
                let target_angle = dy.atan2(dx);
                let prev_angle = client_chunk.cell_angles[old_idx as usize];
                let seed = client_chunk.cell_seeds[old_idx as usize];
                next_angles[new_local_idx as usize] = target_angle;
                next_seeds[new_local_idx as usize] = seed;
                transitions.push(AntTransition {
                    old_idx,
                    new_idx: new_local_idx,
                    prev_angle,
                    target_angle,
                    seed,
                    moving: true,
                });
            } else {
                let seed = (delta.chunk_idx as u16)
                    .wrapping_mul(131)
                    .wrapping_add(new_local_idx);
                let border_angle = infer_entry_angle(new_col, new_row, seed);
                next_angles[new_local_idx as usize] = border_angle;
                next_seeds[new_local_idx as usize] = seed;
                transitions.push(AntTransition {
                    old_idx: new_local_idx,
                    new_idx: new_local_idx,
                    prev_angle: border_angle,
                    target_angle: border_angle,
                    seed,
                    moving: true,
                });
            }

            new_bits &= new_bits - 1;
        }
    }

    client_chunk.cell_angles = next_angles;
    client_chunk.cell_seeds = next_seeds;
    client_chunk.ant_transitions = transitions;

    for strength in client_chunk.pheromone_strengths.iter_mut() {
        *strength = strength.saturating_sub(1);
    }

    for (board_idx, mut board) in delta.pheromone_bitboards.into_iter().enumerate() {
        while board != 0 {
            let bit_idx = board.trailing_zeros();
            let i = (board_idx << 6) + bit_idx as usize;
            client_chunk.pheromone_strengths[i] =
                client_chunk.pheromone_strengths[i].saturating_add(10);
            board &= board - 1;
        }
    }

    for (idx, quantity) in delta.dirty_food {
        if let Some(slot) = client_chunk.food_quantities.get_mut(idx as usize) {
            *slot = quantity;
        }
    }
}

fn infer_entry_angle(col: i32, row: i32, seed: u16) -> f32 {
    if col == 0 {
        0.0
    } else if col == 31 {
        PI
    } else if row == 0 {
        FRAC_PI_2
    } else if row == 31 {
        -FRAC_PI_2
    } else {
        ((seed as f32) * 0.618_034).fract() * TAU - PI
    }
}

fn lerp_angle(a: f32, b: f32, t: f32) -> f32 {
    let mut diff = (b - a) % TAU;
    if diff > PI {
        diff -= TAU;
    } else if diff < -PI {
        diff += TAU;
    }
    a + diff * t
}

fn pheromone_color(t: f32) -> (u8, u8, u8, u8) {
    let eased = t.powf(0.75);
    let r = (18.0 + eased * 135.0) as u8;
    let g = (165.0 + eased * 88.0) as u8;
    let b = (155.0 + eased * 80.0) as u8;
    let a = (24.0 + eased * 195.0).min(230.0) as u8;
    (r, g, b, a)
}

impl Drop for GameClient {
    fn drop(&mut self) {
        self.socket.set_onopen(None);
        self.socket.set_onclose(None);
        self.socket.set_onerror(None);
        self.socket.set_onmessage(None);
        let _ = self.socket.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortest_angle_interpolation() {
        let wrapped = lerp_angle(PI - 0.1, -PI + 0.1, 0.5);
        assert!(wrapped.abs() > PI - 0.05);
        assert!((lerp_angle(0.0, FRAC_PI_2, 0.5) - FRAC_PI_2 * 0.5).abs() < 1e-5);
    }

    #[test]
    fn decodes_all_server_errors_without_packet_collision() {
        let cases = [
            NetError::BadRequest,
            NetError::ServerFull,
            NetError::InvalidRequest,
            NetError::EngineFailure,
            NetError::ServerFailure,
        ];
        for expected in cases {
            let bytes = wincode::serialize(&expected).unwrap();
            assert_eq!(bytes.len(), 4);
            match decode_server_message(&bytes) {
                Some(DecodedMessage::Error(actual)) => assert_eq!(actual, expected),
                _ => panic!("expected DecodedMessage::Error({expected:?})"),
            }
        }

        let welcome = ServerPacket::Welcome {
            nest_idx: 0,
            map_area: 1024,
            no_of_chunks: 1,
            chunks_per_player: 1,
            snapshots: Vec::new(),
        };
        let welcome_bytes = wincode::serialize(&welcome).unwrap();
        assert!(matches!(
            decode_server_message(&welcome_bytes),
            Some(DecodedMessage::Packet(ServerPacket::Welcome { .. }))
        ));

        assert!(decode_server_message(&[0, 1]).is_none());
    }

    #[test]
    fn server_error_transitions_respect_session_phase() {
        let mut state = ClientState::default();
        assert!(apply_server_error(&mut state, NetError::ServerFull));
        assert_eq!(state.connection_state, 4);
        assert_eq!(state.fatal_error_code, ERR_SERVER_FULL);

        // Fatal errors should not be overwritten by a subsequent generic close.
        if state.fatal_error_code == ERR_NONE {
            state.fatal_error_code = ERR_LINK_CLOSED;
        }
        assert_eq!(state.fatal_error_code, ERR_SERVER_FULL);

        // Non-fatal request error while live should keep the session open and bump notice_seq.
        let mut live = ClientState {
            connection_state: 2,
            map_area: 1024,
            ..Default::default()
        };
        assert!(!apply_server_error(&mut live, NetError::BadRequest));
        assert_eq!(live.connection_state, 2);
        assert_eq!(live.fatal_error_code, ERR_NONE);
        assert_eq!(live.notice_code, ERR_BAD_REQUEST);
        assert_eq!(live.notice_seq, 1);

        // Same request error before Welcome is fatal to joining.
        let mut joining = ClientState {
            connection_state: 1,
            ..Default::default()
        };
        assert!(apply_server_error(&mut joining, NetError::BadRequest));
        assert_eq!(joining.connection_state, 4);
        assert_eq!(joining.fatal_error_code, ERR_BAD_REQUEST);
    }

    #[test]
    fn ignores_out_of_bounds_food_indices() {
        let snapshot = forage_network::ChunkSnapshot {
            chunk_idx: 0,
            tick_count: 1,
            ant_bitboards: [0u64; 16],
            pheromone_strengths: [0; CHUNK_AREA],
            food_quantities: vec![(CHUNK_AREA as u16 + 5, 50), (3, 12)],
        };
        let (_, mut chunk) = build_chunk_from_snapshot(snapshot);
        assert_eq!(chunk.food_quantities[3], 12);

        let delta = forage_network::ChunkDelta {
            chunk_idx: 0,
            tick_count: 2,
            ant_bitboards: [0u64; 16],
            pheromone_bitboards: [0u64; 16],
            dirty_food: vec![(u16::MAX, 25), (3, 8)],
        };
        apply_chunk_delta(&mut chunk, delta);
        assert_eq!(chunk.food_quantities[3], 8);
    }

    #[test]
    fn delta_tracks_ant_heading_and_pheromone() {
        let snapshot = forage_network::ChunkSnapshot {
            chunk_idx: 0,
            tick_count: 1,
            ant_bitboards: {
                let mut b = [0u64; 16];
                b[0] = 1u64 << 0;
                b
            },
            pheromone_strengths: [0; CHUNK_AREA],
            food_quantities: vec![(10, 80)],
        };

        let (_, mut chunk) = build_chunk_from_snapshot(snapshot);
        assert_eq!(chunk.food_quantities[10], 80);
        assert_eq!(chunk.ant_transitions.len(), 1);
        assert!(!chunk.ant_transitions[0].moving);

        let delta = forage_network::ChunkDelta {
            chunk_idx: 0,
            tick_count: 2,
            ant_bitboards: {
                let mut b = [0u64; 16];
                b[0] = 1u64 << 33;
                b
            },
            pheromone_bitboards: {
                let mut b = [0u64; 16];
                b[0] = 1u64 << 33;
                b
            },
            dirty_food: vec![(10, 78)],
        };

        apply_chunk_delta(&mut chunk, delta);
        assert_eq!(chunk.food_quantities[10], 78);
        assert_eq!(chunk.pheromone_strengths[33], 10);
        assert_eq!(chunk.ant_transitions.len(), 1);
        let tr = chunk.ant_transitions[0];
        assert!(tr.moving);
        assert_eq!(tr.old_idx, 0);
        assert_eq!(tr.new_idx, 33);
        assert!((tr.target_angle - std::f32::consts::FRAC_PI_4).abs() < 1e-4);
    }
}
