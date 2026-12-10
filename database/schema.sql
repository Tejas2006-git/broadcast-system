-- =====================================================
-- Centralized Multi-Display Broadcasting System
-- MySQL Database Schema
-- =====================================================

CREATE DATABASE IF NOT EXISTS broadcast_system;
USE broadcast_system;

-- Admin table
CREATE TABLE IF NOT EXISTS admins (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    email VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Displays table
CREATE TABLE IF NOT EXISTS displays (
    id INT AUTO_INCREMENT PRIMARY KEY,
    display_id VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    location VARCHAR(200),
    description TEXT,
    status ENUM('online', 'offline') DEFAULT 'offline',
    is_active BOOLEAN DEFAULT TRUE,
    current_content_id INT DEFAULT NULL,
    current_broadcast_id INT DEFAULT NULL,
    connected_at TIMESTAMP NULL,
    last_active TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Media table
CREATE TABLE IF NOT EXISTS media (
    id INT AUTO_INCREMENT PRIMARY KEY,
    filename VARCHAR(255) NOT NULL,
    original_name VARCHAR(255) NOT NULL,
    file_type ENUM('image', 'video', 'pdf', 'announcement') NOT NULL,
    mime_type VARCHAR(100),
    file_size BIGINT DEFAULT 0,
    file_path VARCHAR(500) NOT NULL,
    thumbnail_path VARCHAR(500),
    content_data LONGTEXT NULL,
    duration INT DEFAULT NULL,
    width INT DEFAULT NULL,
    height INT DEFAULT NULL,
    tags VARCHAR(500),
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Broadcasts table
CREATE TABLE IF NOT EXISTS broadcasts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    broadcast_id VARCHAR(50) UNIQUE NOT NULL,
    title VARCHAR(200) NOT NULL,
    broadcast_type ENUM('group', 'individual', 'playlist') DEFAULT 'group',
    status ENUM('active', 'scheduled', 'completed', 'failed', 'stopped') DEFAULT 'scheduled',
    start_time TIMESTAMP NULL,
    end_time TIMESTAMP NULL,
    duration INT DEFAULT NULL,
    loop_playlist BOOLEAN DEFAULT TRUE,
    image_duration INT DEFAULT 10,
    priority ENUM('low', 'normal', 'high', 'urgent') DEFAULT 'normal',
    display_count INT DEFAULT 0,
    notes TEXT,
    created_by INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
);

-- Ordered Playlist Items for multi-media / multi-video broadcasts
CREATE TABLE IF NOT EXISTS broadcast_playlist_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    broadcast_id INT NOT NULL,
    media_id INT NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    duration_seconds INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE,
    FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE,
    INDEX idx_broadcast_order (broadcast_id, sort_order)
);

-- Broadcast_Displays junction table
CREATE TABLE IF NOT EXISTS broadcast_displays (
    id INT AUTO_INCREMENT PRIMARY KEY,
    broadcast_id INT NOT NULL,
    display_id INT NOT NULL,
    media_id INT NOT NULL,
    status ENUM('pending', 'playing', 'completed', 'failed') DEFAULT 'pending',
    error_message TEXT NULL,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE,
    FOREIGN KEY (display_id) REFERENCES displays(id) ON DELETE CASCADE,
    FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE,
    UNIQUE KEY unique_broadcast_display (broadcast_id, display_id)
);

-- TV Pairing Codes table
CREATE TABLE IF NOT EXISTS tv_pairing_codes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(12) UNIQUE NOT NULL,
    tv_name VARCHAR(100) NULL,
    location VARCHAR(200) NULL,
    display_id VARCHAR(20) NULL,
    source ENUM('admin', 'tv') DEFAULT 'admin',
    status ENUM('pending', 'paired', 'expired') DEFAULT 'pending',
    expires_at TIMESTAMP NOT NULL,
    paired_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Chunked / Resumable Upload Sessions table
CREATE TABLE IF NOT EXISTS upload_sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    session_id VARCHAR(64) UNIQUE NOT NULL,
    original_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    file_size BIGINT NOT NULL,
    total_chunks INT NOT NULL,
    uploaded_parts LONGTEXT NULL,
    storage_mode ENUM('railway-s3', 'cloudinary', 'local') NOT NULL DEFAULT 'local',
    storage_key VARCHAR(500) NOT NULL,
    s3_upload_id VARCHAR(255) NULL,
    status ENUM('in_progress', 'completed', 'aborted') DEFAULT 'in_progress',
    created_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- =====================================================
-- Initial Data Seeding
-- =====================================================

-- Default admin account (password: admin123)
INSERT INTO admins (username, password_hash, email) VALUES
('admin', '$2b$10$ZkNi4f5JM65rEa/C0u33V.JYHJFR0TDp4ft78ZR/FbL9ZBxnq7FVO', 'admin@broadcastsystem.com')
ON DUPLICATE KEY UPDATE username = username;

-- Sample LED Displays (11 displays)
INSERT INTO displays (display_id, name, location, description, status, is_active) VALUES
('LED01', 'LED Display 01', 'Main Lobby', 'Primary entrance display', 'offline', TRUE),
('LED02', 'LED Display 02', 'Reception Area', 'Guest reception display', 'offline', TRUE),
('LED03', 'LED Display 03', 'Conference Room A', 'Conference room display', 'offline', TRUE),
('LED04', 'LED Display 04', 'Conference Room B', 'Secondary conference display', 'offline', TRUE),
('LED05', 'LED Display 05', 'Cafeteria', 'Staff cafeteria display', 'offline', TRUE),
('LED06', 'LED Display 06', 'Main Corridor', 'Hallway display - Floor 1', 'offline', TRUE),
('LED07', 'LED Display 07', 'Second Floor Lobby', 'Second floor entrance', 'offline', TRUE),
('LED08', 'LED Display 08', 'HR Department', 'HR department display', 'offline', TRUE),
('LED09', 'LED Display 09', 'IT Department', 'IT department display', 'offline', TRUE),
('LED10', 'LED Display 10', 'Executive Lounge', 'Executive area display', 'offline', TRUE),
('LED11', 'LED Display 11', 'Exit Gate', 'Building exit display', 'offline', TRUE)
ON DUPLICATE KEY UPDATE name = name;
