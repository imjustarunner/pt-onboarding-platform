import pool from '../config/database.js';

class Module {
  static assignableLessonSql() {
    return `m.is_active = TRUE
      AND COALESCE(m.is_archived, 0) = 0
      AND COALESCE(m.publish_status, 'published') <> 'draft'
      AND EXISTS (SELECT 1 FROM module_content c WHERE c.module_id = m.id)
      AND NOT EXISTS (SELECT 1 FROM module_content c WHERE c.module_id = m.id AND c.content_type = 'form')`;
  }

  static async findAssignableLessons(agencyId) {
    const [rows] = await pool.execute(`
      SELECT m.id, m.title, m.description FROM modules m
      WHERE (m.agency_id = ? OR (m.agency_id IS NULL AND m.is_shared = TRUE))
        AND ${this.assignableLessonSql()}
      ORDER BY m.title, m.id`, [agencyId]);
    return rows;
  }

  static customInputFlagSql() {
    return "EXISTS (SELECT 1 FROM module_content mc WHERE mc.module_id = m.id AND mc.content_type = 'form') AS is_custom_input_module";
  }

  static async findAll(includeInactive = false, filters = {}) {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag} FROM modules m LEFT JOIN icons i ON m.icon_id = i.id`;
    } else {
      query = `SELECT m.*, ${customFlag} FROM modules m`;
    }
    
    const params = [];
    const conditions = [];
    
    if (!includeInactive) {
      conditions.push('m.is_active = TRUE');
    }
    
    // Exclude archived by default
    if (!filters.includeArchived) {
      conditions.push('(m.is_archived = FALSE OR m.is_archived IS NULL)');
    }
    
    if (filters.agencyId !== undefined) {
      if (filters.agencyId === null) {
        conditions.push('m.agency_id IS NULL');
      } else {
        conditions.push('m.agency_id = ?');
        params.push(filters.agencyId);
      }
    }
    
    if (filters.trackId !== undefined) {
      conditions.push('m.track_id = ?');
      params.push(filters.trackId);
    }
    
    if (filters.isShared !== undefined) {
      conditions.push('m.is_shared = ?');
      params.push(filters.isShared);
    }
    
    if (filters.isAlwaysAccessible !== undefined) {
      conditions.push('m.is_always_accessible = ?');
      params.push(filters.isAlwaysAccessible);
    }
    
    if (filters.isPublic !== undefined) {
      conditions.push('m.is_public = ?');
      params.push(filters.isPublic);
    }
    
    if (filters.isStandalone !== undefined) {
      conditions.push('m.is_standalone = ?');
      params.push(filters.isStandalone);
    }
    
    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    
    query += ' ORDER BY m.order_index ASC, m.created_at ASC';
    
    const [rows] = await pool.execute(query, params);
    
    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }
    
    return rows;
  }
  
  static async findShared() {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag} FROM modules m LEFT JOIN icons i ON m.icon_id = i.id WHERE m.is_shared = TRUE AND m.is_active = TRUE ORDER BY m.order_index ASC, m.created_at ASC`;
    } else {
      query = `SELECT m.*, ${customFlag} FROM modules m WHERE m.is_shared = TRUE AND m.is_active = TRUE ORDER BY m.order_index ASC, m.created_at ASC`;
    }
    
    const [rows] = await pool.execute(query);
    
    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }
    
    return rows;
  }
  
  static async findByAgency(agencyId, includeInactive = false) {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag} FROM modules m LEFT JOIN icons i ON m.icon_id = i.id WHERE m.agency_id = ?`;
    } else {
      query = `SELECT m.*, ${customFlag} FROM modules m WHERE m.agency_id = ?`;
    }
    const params = [agencyId];
    
    if (!includeInactive) {
      query += ' AND m.is_active = TRUE';
    }
    query += ' ORDER BY m.order_index ASC, m.created_at ASC';
    
    const [rows] = await pool.execute(query, params);
    
    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }
    
    return rows;
  }

  // "Orphan" modules: created by a user, but not assigned to an agency and not shared.
  // This can happen if the UI didn't collect agencyId at creation time. We surface these
  // for admins/support so they can fix the agency assignment.
  static async findUnassignedByCreator(createdByUserId, includeInactive = false) {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag}
        FROM modules m
        LEFT JOIN icons i ON m.icon_id = i.id
        WHERE m.created_by_user_id = ?
          AND m.is_shared = FALSE
          AND m.agency_id IS NULL
          AND (m.is_archived = FALSE OR m.is_archived IS NULL)
      `;
    } else {
      query = `SELECT m.*, ${customFlag}
        FROM modules m
        WHERE m.created_by_user_id = ?
          AND m.is_shared = FALSE
          AND m.agency_id IS NULL
          AND (m.is_archived = FALSE OR m.is_archived IS NULL)
      `;
    }

    const params = [createdByUserId];

    if (!includeInactive) {
      query += ' AND m.is_active = TRUE';
    }
    query += ' ORDER BY m.order_index ASC, m.created_at ASC';

    const [rows] = await pool.execute(query, params);

    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }

    return rows;
  }
  
  static async findByTrack(trackId, includeInactive = false) {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag} FROM modules m LEFT JOIN icons i ON m.icon_id = i.id WHERE m.track_id = ?`;
    } else {
      query = `SELECT m.*, ${customFlag} FROM modules m WHERE m.track_id = ?`;
    }
    const params = [trackId];
    
    if (!includeInactive) {
      query += ' AND m.is_active = TRUE';
    }
    query += ' ORDER BY m.order_index ASC, m.created_at ASC';
    
    const [rows] = await pool.execute(query, params);
    
    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }
    
    return rows;
  }

  static async findById(id) {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag} FROM modules m LEFT JOIN icons i ON m.icon_id = i.id WHERE m.id = ?`;
    } else {
      query = `SELECT m.*, ${customFlag} FROM modules m WHERE m.id = ?`;
    }
    
    const [rows] = await pool.execute(query, [id]);
    
    // If icon_id column doesn't exist, set icon fields to null
    if (rows[0] && !hasIconColumn) {
      rows[0].icon_id = null;
      rows[0].icon_file_path = null;
      rows[0].icon_name = null;
    }
    
    return rows[0] || null;
  }

  static async create(moduleData) {
    const { 
      title, 
      description, 
      orderIndex, 
      isActive, 
      agencyId, 
      trackId, 
      isShared, 
      sourceModuleId, 
      createdByUserId,
      isAlwaysAccessible,
      isPublic,
      isStandalone,
      standaloneCategory,
      estimatedTimeMinutes,
      iconId,
      publishStatus,
      appendCourseStep
    } = moduleData;

    const resolvedPublish =
      publishStatus === 'draft' || publishStatus === 'published'
        ? publishStatus
        : (isActive === false ? 'draft' : 'published');
    
    const insertModule = db => db.execute(
      `INSERT INTO modules (
        title, description, order_index, is_active, publish_status,
        agency_id, track_id, is_shared, source_module_id, created_by_user_id,
        is_always_accessible, is_public, is_standalone, standalone_category, estimated_time_minutes, icon_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title, 
        description || null, 
        orderIndex || 0, 
        isActive !== undefined ? isActive : true,
        resolvedPublish,
        agencyId || null,
        trackId || null,
        isShared !== undefined ? isShared : false,
        sourceModuleId || null,
        createdByUserId || null,
        isAlwaysAccessible !== undefined ? isAlwaysAccessible : false,
        isPublic !== undefined ? isPublic : false,
        isStandalone !== undefined ? isStandalone : false,
        standaloneCategory || null,
        estimatedTimeMinutes !== undefined && estimatedTimeMinutes !== null && estimatedTimeMinutes !== '' ? estimatedTimeMinutes : null,
        iconId || null
      ]
    );
    if (!appendCourseStep) {
      const [result] = await insertModule(pool);
      return this.findById(result.insertId);
    }

    const db = await pool.getConnection();
    let moduleId;
    try {
      await db.beginTransaction();
      const [[course]] = await db.execute(`SELECT id FROM training_tracks
        WHERE id=? AND agency_id <=> ? AND COALESCE(is_archived,0)=0 FOR UPDATE`, [trackId, agencyId || null]);
      if (!course) throw Object.assign(new Error('Choose an active course from the lesson’s company.'), { status: 409 });
      const [created] = await insertModule(db);
      moduleId = created.insertId;
      const [[last]] = await db.execute(`SELECT COALESCE(MAX(order_index),-1) AS last_step
        FROM training_focus_steps WHERE training_focus_id=?`, [trackId]);
      const [[legacy]] = await db.execute(`SELECT COALESCE(MAX(order_index),-1) AS last_lesson
        FROM track_modules WHERE track_id=?`, [trackId]);
      const index = Math.max(Number(last.last_step), Number(legacy.last_lesson)) + 1;
      await db.execute('INSERT INTO track_modules (track_id,module_id,order_index) VALUES (?,?,?)', [trackId, moduleId, index]);
      await db.execute(`INSERT INTO training_focus_steps (training_focus_id,step_type,reference_id,order_index)
        VALUES (?,'module',?,?)`, [trackId, moduleId, index]);
      await db.commit();
    } catch (error) {
      await db.rollback();
      throw error;
    } finally {
      db.release();
    }
    return this.findById(moduleId);
  }

  static async update(id, moduleData) {
    const { 
      title, 
      description, 
      orderIndex, 
      isActive, 
      agencyId, 
      trackId, 
      isShared, 
      sourceModuleId,
      isAlwaysAccessible,
      isPublic,
      isStandalone,
      standaloneCategory,
      estimatedTimeMinutes,
      iconId,
      publishStatus,
      bumpVersion
    } = moduleData;
    const updates = [];
    const values = [];

    if (title !== undefined) {
      updates.push('title = ?');
      values.push(title);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      values.push(description);
    }
    if (orderIndex !== undefined) {
      updates.push('order_index = ?');
      values.push(orderIndex);
    }
    if (isActive !== undefined) {
      updates.push('is_active = ?');
      values.push(isActive);
    }
    if (publishStatus !== undefined) {
      updates.push('publish_status = ?');
      values.push(publishStatus === 'draft' ? 'draft' : 'published');
    }
    if (bumpVersion) {
      updates.push('version = COALESCE(version, 1) + 1');
      updates.push('published_at = NOW()');
    }
    if (agencyId !== undefined) {
      updates.push('agency_id = ?');
      values.push(agencyId);
    }
    if (trackId !== undefined) {
      updates.push('track_id = ?');
      values.push(trackId);
    }
    if (isShared !== undefined) {
      updates.push('is_shared = ?');
      values.push(isShared);
    }
    if (sourceModuleId !== undefined) {
      updates.push('source_module_id = ?');
      values.push(sourceModuleId);
    }
    if (isAlwaysAccessible !== undefined) {
      updates.push('is_always_accessible = ?');
      values.push(isAlwaysAccessible);
    }
    if (isPublic !== undefined) {
      updates.push('is_public = ?');
      values.push(isPublic);
    }
    if (isStandalone !== undefined) {
      updates.push('is_standalone = ?');
      values.push(isStandalone);
    }
    if (standaloneCategory !== undefined) {
      updates.push('standalone_category = ?');
      values.push(standaloneCategory);
    }
    if (estimatedTimeMinutes !== undefined) {
      updates.push('estimated_time_minutes = ?');
      values.push(estimatedTimeMinutes === '' ? null : estimatedTimeMinutes);
    }
    if (iconId !== undefined) {
      updates.push('icon_id = ?');
      values.push(iconId);
    }

    if (updates.length === 0) return this.findById(id);

    values.push(id);
    await pool.execute(
      `UPDATE modules SET ${updates.join(', ')} WHERE id = ?`,
      values
    );
    return this.findById(id);
  }
  
  static async findPublicModules() {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag} FROM modules m LEFT JOIN icons i ON m.icon_id = i.id 
               WHERE (m.is_always_accessible = TRUE OR m.is_public = TRUE) 
               AND m.is_active = TRUE 
               ORDER BY m.order_index ASC, m.created_at ASC`;
    } else {
      query = `SELECT m.*, ${customFlag} FROM modules m 
               WHERE (m.is_always_accessible = TRUE OR m.is_public = TRUE) 
               AND m.is_active = TRUE 
               ORDER BY m.order_index ASC, m.created_at ASC`;
    }
    
    const [rows] = await pool.execute(query);
    
    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }
    
    return rows;
  }
  
  static async findStandaloneModules(category = null) {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    const customFlag = Module.customInputFlagSql();
    let query;
    if (hasIconColumn) {
      query = `SELECT m.*, i.file_path as icon_file_path, i.name as icon_name, ${customFlag} FROM modules m LEFT JOIN icons i ON m.icon_id = i.id 
               WHERE m.is_standalone = TRUE AND m.is_active = TRUE`;
    } else {
      query = `SELECT m.*, ${customFlag} FROM modules m 
               WHERE m.is_standalone = TRUE AND m.is_active = TRUE`;
    }
    const params = [];
    
    if (category) {
      query += ' AND m.standalone_category = ?';
      params.push(category);
    }
    
    query += ' ORDER BY m.order_index ASC, m.created_at ASC';
    
    const [rows] = await pool.execute(query, params);
    
    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }
    
    return rows;
  }

  static async archive(id, archivedByUserId, archivedByAgencyId = null) {
    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    if (hasAgencyColumn) {
      const [result] = await pool.execute(
        'UPDATE modules SET is_archived = TRUE, archived_at = NOW(), archived_by_user_id = ?, archived_by_agency_id = ? WHERE id = ?',
        [archivedByUserId, archivedByAgencyId, id]
      );
      return result.affectedRows > 0;
    } else {
      const [result] = await pool.execute(
        'UPDATE modules SET is_archived = TRUE, archived_at = NOW(), archived_by_user_id = ? WHERE id = ?',
        [archivedByUserId, id]
      );
      return result.affectedRows > 0;
    }
  }

  static async restore(id, userAgencyIds = []) {
    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    if (hasAgencyColumn && userAgencyIds.length > 0) {
      // Only restore if user's agency matches archived_by_agency_id
      const placeholders = userAgencyIds.map(() => '?').join(',');
      const [result] = await pool.execute(
        `UPDATE modules SET is_archived = FALSE, archived_at = NULL, archived_by_user_id = NULL, archived_by_agency_id = NULL WHERE id = ? AND is_archived = TRUE AND archived_by_agency_id IN (${placeholders})`,
        [id, ...userAgencyIds]
      );
      return result.affectedRows > 0;
    } else {
      const [result] = await pool.execute(
        'UPDATE modules SET is_archived = FALSE, archived_at = NULL, archived_by_user_id = NULL WHERE id = ? AND is_archived = TRUE',
        [id]
      );
      return result.affectedRows > 0;
    }
  }

  static async delete(id, userAgencyIds = []) {
    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    if (hasAgencyColumn && userAgencyIds.length > 0) {
      // Only delete if user's agency matches archived_by_agency_id
      const placeholders = userAgencyIds.map(() => '?').join(',');
      const [result] = await pool.execute(
        `DELETE FROM modules WHERE id = ? AND is_archived = TRUE AND archived_by_agency_id IN (${placeholders})`,
        [id, ...userAgencyIds]
      );
      return result.affectedRows > 0;
    } else {
      const [result] = await pool.execute(
        'DELETE FROM modules WHERE id = ? AND is_archived = TRUE',
        [id]
      );
      return result.affectedRows > 0;
    }
  }

  static async findAllArchived(filters = {}) {
    // Check if icon_id column exists
    let hasIconColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'icon_id'"
      );
      hasIconColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for icon_id column:', err);
    }

    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'modules' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    const { agencyIds, userRole } = filters;
    let query;
    if (hasIconColumn) {
      query = 'SELECT m.*, i.file_path as icon_file_path, i.name as icon_name FROM modules m LEFT JOIN icons i ON m.icon_id = i.id WHERE m.is_archived = TRUE';
    } else {
      query = 'SELECT * FROM modules WHERE is_archived = TRUE';
    }
    const params = [];

    // Filter by archived_by_agency_id
    // - If agencyIds is null (super_admin, no filter), don't filter
    // - If agencyIds is an array, filter by those agencies
    if (hasAgencyColumn && agencyIds !== null && agencyIds !== undefined && agencyIds.length > 0) {
      const placeholders = agencyIds.map(() => '?').join(',');
      query += hasIconColumn ? ` AND m.archived_by_agency_id IN (${placeholders})` : ` AND archived_by_agency_id IN (${placeholders})`;
      params.push(...agencyIds);
    } else if (hasAgencyColumn && userRole !== 'super_admin') {
      // For non-super_admin users, if no agencyIds provided, return empty (they shouldn't see anything)
      query += hasIconColumn ? ' AND 1=0' : ' AND 1=0'; // Always false condition
    }

    query += hasIconColumn ? ' ORDER BY m.archived_at DESC' : ' ORDER BY archived_at DESC';
    const [rows] = await pool.execute(query, params);
    
    // If icon_id column doesn't exist, set icon fields to null for all rows
    if (!hasIconColumn) {
      rows.forEach(row => {
        row.icon_id = null;
        row.icon_file_path = null;
        row.icon_name = null;
      });
    }
    
    return rows;
  }
}

export default Module;

