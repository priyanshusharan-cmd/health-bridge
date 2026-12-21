"""How a person is named inside other documents: a copy, so history still reads right after they leave."""


def person(user: dict) -> dict:
    """Takes the signed-in user or a row from the users collection."""
    return {'id': user.get('id') or user['_id'], 'name': user['name']}


def author(user: dict) -> dict:
    return {**person(user), 'role': user['role']}
