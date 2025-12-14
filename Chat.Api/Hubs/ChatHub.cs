using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

[Authorize]
public class ChatHub : Hub
{
    private static readonly ConcurrentDictionary<string, string> _userConnections = new();
    private static readonly ConcurrentDictionary<string, HashSet<string>> _roomUsers = new();
    private static readonly ConcurrentDictionary<string, RoomInfo> _rooms = new();

    public class RoomInfo
    {
        public string Id { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string CreatorId { get; set; } = string.Empty;
        public string CreatorName { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public bool IsPrivate { get; set; }
    }

    public override async Task OnConnectedAsync()
    {
        var userId = Context.User?.FindFirst("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress")?.Value
                    ?? Context.User?.Identity?.Name
                    ?? "Anonymous";

        _userConnections[Context.ConnectionId] = userId;

        // Initialize general room if it doesn't exist
        _rooms.GetOrAdd("general", _ => new RoomInfo
        {
            Id = "general",
            Name = "General",
            CreatorId = "system",
            CreatorName = "System",
            CreatedAt = DateTime.UtcNow,
            IsPrivate = false
        });

        // Auto-join general room
        await JoinRoom("general");

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (_userConnections.TryRemove(Context.ConnectionId, out var userId))
        {
            // Remove user from all rooms
            foreach (var room in _roomUsers)
            {
                if (room.Value.Remove(userId))
                {
                    await Clients.Group(room.Key).SendAsync("UserLeft", room.Key, userId, userId);
                }
            }
        }

        await base.OnDisconnectedAsync(exception);
    }

    public async Task JoinRoom(string roomId)
    {
        var userId = _userConnections.GetValueOrDefault(Context.ConnectionId, "Anonymous");
        var userName = Context.User?.FindFirst("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name")?.Value
                      ?? Context.User?.Identity?.Name
                      ?? "Anonymous";

        await Groups.AddToGroupAsync(Context.ConnectionId, roomId);

        var roomUsers = _roomUsers.GetOrAdd(roomId, _ => new HashSet<string>());
        if (roomUsers.Add(userId))
        {
            await Clients.Group(roomId).SendAsync("UserJoined", roomId, userId, userName);
        }
    }

    public async Task LeaveRoom(string roomId)
    {
        var userId = _userConnections.GetValueOrDefault(Context.ConnectionId, "Anonymous");
        var userName = Context.User?.FindFirst("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name")?.Value
                      ?? Context.User?.Identity?.Name
                      ?? "Anonymous";

        await Groups.RemoveFromGroupAsync(Context.ConnectionId, roomId);

        if (_roomUsers.TryGetValue(roomId, out var roomUsers))
        {
            if (roomUsers.Remove(userId))
            {
                await Clients.Group(roomId).SendAsync("UserLeft", roomId, userId, userName);
            }
        }
    }

    public async Task SendMessage(string roomId, string message)
    {
        var userId = _userConnections.GetValueOrDefault(Context.ConnectionId, "Anonymous");
        var userName = Context.User?.FindFirst("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name")?.Value
                      ?? Context.User?.Identity?.Name
                      ?? "Anonymous";

        var messageData = new
        {
            id = Guid.NewGuid().ToString(),
            senderId = userId,
            senderName = userName,
            content = message,
            timestamp = DateTime.UtcNow,
            roomId = roomId
        };

        await Clients.Group(roomId).SendAsync("ReceiveMessage", messageData);
    }

    public async Task<RoomInfo> CreateRoom(string roomName, bool isPrivate = false)
    {
        var userId = _userConnections.GetValueOrDefault(Context.ConnectionId, "Anonymous");
        var userName = Context.User?.FindFirst("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name")?.Value
                      ?? Context.User?.Identity?.Name
                      ?? "Anonymous";

        var roomId = $"room_{Guid.NewGuid().ToString().Substring(0, 8)}";

        var roomInfo = new RoomInfo
        {
            Id = roomId,
            Name = roomName,
            CreatorId = userId,
            CreatorName = userName,
            CreatedAt = DateTime.UtcNow,
            IsPrivate = isPrivate
        };

        _rooms[roomId] = roomInfo;

        // Auto-join the creator to the room
        await JoinRoom(roomId);

        // Notify all connected clients about the new room
        await Clients.All.SendAsync("RoomCreated", roomInfo);

        return roomInfo;
    }

    public IEnumerable<RoomInfo> GetRooms()
    {
        return _rooms.Values.Where(r => !r.IsPrivate || IsUserInRoom(r.Id, _userConnections.GetValueOrDefault(Context.ConnectionId, "Anonymous")));
    }

    private bool IsUserInRoom(string roomId, string userId)
    {
        return _roomUsers.TryGetValue(roomId, out var users) && users.Contains(userId);
    }
}