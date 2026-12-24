# -*- coding: utf-8 -*-
"""База данных проекта: подключение и миграции. SQLite входит в стандартную библиотеку Python."""
import datetime as dt
import os
import sqlite3

MIGRATIONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'migrations')
KZ_TIME = dt.timezone(dt.timedelta(hours=5))      # с марта 2024 года во всем Казахстане UTC+5


def now():
    """Текущее время Казахстана в виде строки: такие строки можно сравнивать прямо в SQL."""
    return dt.datetime.now(KZ_TIME).isoformat(timespec='seconds')


def connect(path):
    if path != ':memory:':
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    con.execute('PRAGMA foreign_keys = ON')
    migrate(con)
    return con


def copy(path):
    """Копия базы в памяти: сборка сайта не должна менять рабочий файл."""
    con = sqlite3.connect(':memory:')
    source = sqlite3.connect(path)
    source.backup(con)
    source.close()
    con.row_factory = sqlite3.Row
    con.execute('PRAGMA foreign_keys = ON')
    migrate(con)
    return con


def migrate(con):
    """Применяет недостающие файлы из папки migrations. Уже примененные пропускаются."""
    con.execute('CREATE TABLE IF NOT EXISTS schema_migrations ('
                'version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    done = {row[0] for row in con.execute('SELECT version FROM schema_migrations')}
    applied = []
    for name in sorted(os.listdir(MIGRATIONS)):
        if not name.endswith('.sql'):
            continue
        version = int(name.split('_', 1)[0])
        if version in done:
            continue
        with open(os.path.join(MIGRATIONS, name), encoding='utf-8') as f:
            script = f.read()
        try:
            con.executescript('BEGIN;\n' + script + '\nCOMMIT;')
        except sqlite3.Error:
            if con.in_transaction:
                con.rollback()
            raise
        con.execute('INSERT INTO schema_migrations VALUES (?, ?, ?)', (version, name, now()))
        con.commit()
        applied.append(name)
    return applied
